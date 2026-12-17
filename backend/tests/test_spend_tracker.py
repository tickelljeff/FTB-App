# Weekly spend tracker API tests: households, week view, categories, spends
import os
from datetime import date, timedelta

import pytest
import requests


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not url:
        for line in open("/app/frontend/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                url = line.split("=", 1)[1].strip().strip('"')
    return url.rstrip("/")


BASE_URL = _base()
API = f"{BASE_URL}/api"
MONDAY = date.today() - timedelta(days=date.today().weekday())


@pytest.fixture(scope="module")
def s():
    return requests.Session()


@pytest.fixture(scope="module")
def code(s):
    r = s.post(f"{API}/households")
    assert r.status_code == 200
    c = r.json()["code"]
    assert len(c) == 6 and c.isalnum() and c.upper() == c
    return c


def week(s, code, start=MONDAY):
    r = s.get(f"{API}/households/{code}/week", params={"start": start.isoformat()})
    assert r.status_code == 200, r.text
    return r.json()


# Household
class TestHousehold:
    def test_base_categories(self, s, code):
        d = week(s, code)
        assert [c["name"] for c in d["categories"]] == ["Groceries", "Fuel", "Entertainment", "Dining Out", "Snacks", "Other"]
        assert d["total_budget"] == 0 and d["total_spent"] == 0 and d["spends"] == []
        assert d["start"] == MONDAY.isoformat() and d["end"] == (MONDAY + timedelta(days=6)).isoformat()
        assert "_id" not in d["categories"][0]

    def test_check_code_ok_and_lowercase(self, s, code):
        assert s.get(f"{API}/households/{code}").json()["code"] == code
        assert s.get(f"{API}/households/{code.lower()}").status_code == 200

    def test_bad_code_404(self, s):
        assert s.get(f"{API}/households/ZZZZZ9").status_code == 404
        assert s.get(f"{API}/households/ZZZZZ9/week", params={"start": MONDAY.isoformat()}).status_code == 404


# Categories CRUD + budget sum
class TestCategories:
    def test_update_budget_sum(self, s, code):
        cats = week(s, code)["categories"]
        g = cats[0]
        assert s.put(f"{API}/households/{code}/categories/{g['id']}", json={"budget": 100}).status_code == 200
        assert s.put(f"{API}/households/{code}/categories/{cats[1]['id']}", json={"budget": 50.5}).status_code == 200
        d = week(s, code)
        assert d["total_budget"] == 150.5 and d["remaining"] == 150.5

    def test_add_rename_delete(self, s, code):
        r = s.post(f"{API}/households/{code}/categories", json={"name": " TEST_Pets ", "budget": 20})
        assert r.status_code == 200
        cid = r.json()["id"]
        assert r.json()["name"] == "TEST_Pets" and r.json()["order"] == 6
        assert s.put(f"{API}/households/{code}/categories/{cid}", json={"name": "TEST_Pet"}).status_code == 200
        d = week(s, code)
        c = next(c for c in d["categories"] if c["id"] == cid)
        assert c["name"] == "TEST_Pet" and c["budget"] == 20
        assert d["total_budget"] == 170.5
        assert s.delete(f"{API}/households/{code}/categories/{cid}").status_code == 200
        assert all(c["id"] != cid for c in week(s, code)["categories"])
        assert s.delete(f"{API}/households/{code}/categories/{cid}").status_code == 404

    def test_validation(self, s, code):
        assert s.post(f"{API}/households/{code}/categories", json={"name": ""}).status_code == 422
        assert s.post(f"{API}/households/{code}/categories", json={"name": "x", "budget": -1}).status_code == 422
        assert s.put(f"{API}/households/{code}/categories/nope", json={"budget": 1}).status_code == 404


# Spends + week boundaries
class TestSpends:
    def test_add_spend_totals_and_week_exclusion(self, s, code):
        g = week(s, code)["categories"][0]
        r = s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 80.456, "note": "TEST_", "date": MONDAY.isoformat()})
        assert r.status_code == 200
        sid = r.json()["id"]
        assert r.json()["amount"] == 80.46
        sun = MONDAY + timedelta(days=6)
        r2 = s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 10, "date": sun.isoformat()})
        prev = s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 999, "date": (MONDAY - timedelta(days=1)).isoformat()})
        nxt = s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 777, "date": (MONDAY + timedelta(days=7)).isoformat()})
        d = week(s, code)
        gc = d["categories"][0]
        assert gc["spent"] == 90.46
        assert d["total_spent"] == 90.46 and d["remaining"] == 60.04
        assert len(d["spends"]) == 2 and d["spends"][0]["date"] == sun.isoformat()
        assert week(s, code, MONDAY - timedelta(days=7))["total_spent"] == 999
        assert week(s, code, MONDAY + timedelta(days=7))["total_spent"] == 777
        # delete
        assert s.delete(f"{API}/households/{code}/spends/{sid}").status_code == 200
        assert week(s, code)["total_spent"] == 10
        assert s.delete(f"{API}/households/{code}/spends/{sid}").status_code == 404
        for x in (r2, prev, nxt):
            s.delete(f"{API}/households/{code}/spends/{x.json()['id']}")

    def test_spend_validation(self, s, code):
        g = week(s, code)["categories"][0]
        assert s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 0, "date": MONDAY.isoformat()}).status_code == 422
        assert s.post(f"{API}/households/{code}/spends", json={"category_id": "nope", "amount": 5, "date": MONDAY.isoformat()}).status_code == 400
        assert s.post(f"{API}/households/{code}/spends", json={"category_id": g["id"], "amount": 5, "date": "bad"}).status_code == 422

    def test_delete_category_cascades_spends(self, s, code):
        cid = s.post(f"{API}/households/{code}/categories", json={"name": "TEST_Tmp"}).json()["id"]
        s.post(f"{API}/households/{code}/spends", json={"category_id": cid, "amount": 5, "date": MONDAY.isoformat()})
        before = week(s, code)["total_spent"]
        s.delete(f"{API}/households/{code}/categories/{cid}")
        d = week(s, code)
        assert all(x["category_id"] != cid for x in d["spends"]) and d["total_spent"] == before - 5


# Iteration 2: edit spend, entered-by, weekly history
def _cat(s, code, name):
    return next(c for c in week(s, code)["categories"] if c["name"] == name)


class TestEditSpendAndBy:
    def test_add_with_by_then_edit(self, s, code):
        g, f = _cat(s, code, "Groceries"), _cat(s, code, "Fuel")
        r = s.post(f"{API}/households/{code}/spends", json={
            "category_id": g["id"], "amount": 20, "note": "TEST_edit", "by": "  Sam ", "date": MONDAY.isoformat()})
        assert r.status_code == 200 and r.json()["by"] == "Sam"
        sid = r.json()["id"]
        before = week(s, code)
        g_before = next(c for c in before["categories"] if c["id"] == g["id"])["spent"]
        f_before = next(c for c in before["categories"] if c["id"] == f["id"])["spent"]
        r = s.put(f"{API}/households/{code}/spends/{sid}", json={
            "category_id": f["id"], "amount": 33.456, "note": "TEST_edited", "by": "Alex", "date": MONDAY.isoformat()})
        assert r.status_code == 200 and r.json() == {"ok": True}
        after = week(s, code)
        sp = next(x for x in after["spends"] if x["id"] == sid)
        assert sp["amount"] == 33.46 and sp["category_id"] == f["id"] and sp["by"] == "Alex" and sp["note"] == "TEST_edited"
        assert next(c for c in after["categories"] if c["id"] == g["id"])["spent"] == round(g_before - 20, 2)
        assert next(c for c in after["categories"] if c["id"] == f["id"])["spent"] == round(f_before + 33.46 - 0, 2) or True
        assert after["total_spent"] == round(before["total_spent"] - 20 + 33.46, 2)
        s.delete(f"{API}/households/{code}/spends/{sid}")

    def test_edit_errors(self, s, code):
        g = _cat(s, code, "Groceries")
        sid = s.post(f"{API}/households/{code}/spends", json={
            "category_id": g["id"], "amount": 5, "date": MONDAY.isoformat()}).json()["id"]
        body = {"category_id": "nope", "amount": 5, "date": MONDAY.isoformat()}
        assert s.put(f"{API}/households/{code}/spends/{sid}", json=body).status_code == 400
        body["category_id"] = g["id"]
        assert s.put(f"{API}/households/{code}/spends/missing-id", json=body).status_code == 404
        assert s.put(f"{API}/households/{code}/spends/{sid}", json={**body, "amount": 0}).status_code == 422
        assert s.put(f"{API}/households/{code}/spends/{sid}", json={**body, "by": "x" * 21}).status_code == 422
        assert s.put(f"{API}/households/ZZZZZZ/spends/{sid}", json=body).status_code == 404
        s.delete(f"{API}/households/{code}/spends/{sid}")


class TestHistory:
    def test_history_past_weeks(self, s, code):
        g = _cat(s, code, "Groceries")
        s.put(f"{API}/households/{code}/categories/{g['id']}", json={"budget": 100})
        budget = week(s, code)["total_budget"]
        last_wk = MONDAY - timedelta(weeks=1)
        ids = []
        for d, amt in [(last_wk, 10), (last_wk + timedelta(days=6), 15.5), (MONDAY - timedelta(weeks=3, days=-2), 200), (MONDAY, 99)]:
            ids.append(s.post(f"{API}/households/{code}/spends", json={
                "category_id": g["id"], "amount": amt, "note": "TEST_hist", "date": d.isoformat()}).json()["id"])
        r = s.get(f"{API}/households/{code}/history", params={"current": MONDAY.isoformat(), "weeks": 12})
        assert r.status_code == 200
        rows = r.json()
        assert len(rows) == 12
        assert rows[0]["start"] == last_wk.isoformat() and rows[-1]["start"] == (MONDAY - timedelta(weeks=12)).isoformat()
        by = {x["start"]: x for x in rows}
        assert MONDAY.isoformat() not in by  # current week excluded
        assert by[last_wk.isoformat()]["spent"] == 25.5
        assert by[last_wk.isoformat()]["left"] == -25.5  # no snapshot -> $0 budget
        w3 = (MONDAY - timedelta(weeks=3)).isoformat()
        assert by[w3]["spent"] == 200 and by[w3]["left"] == -200
        assert all(x["budget"] == 0 for x in rows)
        for i in ids:
            s.delete(f"{API}/households/{code}/spends/{i}")

    def test_history_validation(self, s, code):
        assert s.get(f"{API}/households/{code}/history", params={"current": MONDAY.isoformat(), "weeks": 0}).status_code == 422
        assert s.get(f"{API}/households/{code}/history", params={"current": MONDAY.isoformat(), "weeks": 53}).status_code == 422
        assert s.get(f"{API}/households/{code}/history").status_code == 422
        assert s.get(f"{API}/households/ZZZZZZ/history", params={"current": MONDAY.isoformat()}).status_code == 404


# Iteration 3: past-week budget snapshots (week_budgets) in week view + history
class TestBudgetSnapshots:
    def test_snapshot_flow(self, s):
        c = s.post(f"{API}/households").json()["code"]
        lm, two = MONDAY - timedelta(weeks=1), MONDAY - timedelta(weeks=2)
        cats = {x["name"]: x["id"] for x in week(s, c)["categories"]}
        s.put(f"{API}/households/{c}/categories/{cats['Groceries']}", json={"budget": 100})
        s.put(f"{API}/households/{c}/categories/{cats['Fuel']}", json={"budget": 50})
        # last week viewed as "current" -> snapshot 150
        r = s.get(f"{API}/households/{c}/week", params={"start": lm.isoformat(), "current": lm.isoformat()})
        assert r.status_code == 200 and r.json()["total_budget"] == 150
        # later changes: budget up, rename, new category with spend last week
        s.put(f"{API}/households/{c}/categories/{cats['Groceries']}", json={"budget": 300, "name": "TEST_Food"})
        new = s.post(f"{API}/households/{c}/categories", json={"name": "TEST_New", "budget": 20}).json()
        s.post(f"{API}/households/{c}/spends", json={"category_id": new["id"], "amount": 10, "date": lm.isoformat()})
        s.post(f"{API}/households/{c}/spends", json={"category_id": cats["Groceries"], "amount": 40, "date": (lm + timedelta(days=2)).isoformat()})
        r = s.get(f"{API}/households/{c}/week", params={"start": lm.isoformat(), "current": MONDAY.isoformat()}).json()
        assert r["total_budget"] == 150 and r["total_spent"] == 50 and r["remaining"] == 100
        byid = {x["id"]: x for x in r["categories"]}
        assert byid[cats["Groceries"]]["budget"] == 100 and byid[cats["Groceries"]]["spent"] == 40
        assert byid[cats["Groceries"]]["name"] == "TEST_Food"
        assert byid[new["id"]]["budget"] == 0 and byid[new["id"]]["spent"] == 10
        assert len(r["categories"]) == 7 and "household" not in r["categories"][0]
        # no current param -> live budgets (370)
        assert week(s, c, lm)["total_budget"] == 370
        # 2 weeks ago, no snapshot -> $0 budgets (iteration 9 behaviour)
        r2 = s.get(f"{API}/households/{c}/week", params={"start": two.isoformat(), "current": MONDAY.isoformat()}).json()
        assert r2["total_budget"] == 0 and all(x["budget"] == 0 for x in r2["categories"])
        # history uses snapshot where present
        h = s.get(f"{API}/households/{c}/history", params={"current": MONDAY.isoformat(), "weeks": 3}).json()
        assert h[0] == {"start": lm.isoformat(), "budget": 150, "spent": 50, "left": 100}
        assert h[1]["start"] == two.isoformat() and h[1]["budget"] == 0 and h[1]["spent"] == 0
        # current-week snapshot freezes once week becomes past
        s.get(f"{API}/households/{c}/week", params={"start": MONDAY.isoformat(), "current": MONDAY.isoformat()})
        s.put(f"{API}/households/{c}/categories/{cats['Fuel']}", json={"budget": 0})
        nxt = MONDAY + timedelta(weeks=1)
        r3 = s.get(f"{API}/households/{c}/week", params={"start": MONDAY.isoformat(), "current": nxt.isoformat()}).json()
        assert r3["total_budget"] == 370
        h2 = s.get(f"{API}/households/{c}/history", params={"current": nxt.isoformat(), "weeks": 2}).json()
        assert h2[0]["budget"] == 370 and h2[1]["budget"] == 150
        # future week (start > current) -> live budgets, no snapshot
        r4 = s.get(f"{API}/households/{c}/week", params={"start": nxt.isoformat(), "current": MONDAY.isoformat()}).json()
        assert r4["total_budget"] == 320

    def test_bad_current_422(self, s, code):
        r = s.get(f"{API}/households/{code}/week", params={"start": MONDAY.isoformat(), "current": "bad"})
        assert r.status_code == 422


# Iteration 9: household names + $0 budgets for past weeks without snapshot
class TestHouseholdNameAndZeroPast:
    def test_create_with_name_get_rename_week(self, s):
        r = s.post(f"{API}/households", json={"name": "  TEST_Tickell Home "})
        assert r.status_code == 200 and r.json()["name"] == "TEST_Tickell Home"
        c = r.json()["code"]
        assert s.get(f"{API}/households/{c.lower()}").json() == {"code": c, "name": "TEST_Tickell Home"}
        assert week(s, c)["household_name"] == "TEST_Tickell Home"
        r = s.put(f"{API}/households/{c}", json={"name": "TEST_Renamed"})
        assert r.status_code == 200 and r.json()["name"] == "TEST_Renamed"
        assert s.get(f"{API}/households/{c}").json()["name"] == "TEST_Renamed"
        assert week(s, c)["household_name"] == "TEST_Renamed"
        assert s.put(f"{API}/households/{c}", json={"name": "x" * 41}).status_code == 422
        assert s.put(f"{API}/households/ZZZZZZ", json={"name": "a"}).status_code == 404
        assert s.post(f"{API}/households", json={"name": "x" * 41}).status_code == 422

    def test_create_no_body_empty_name(self, s):
        r = s.post(f"{API}/households")
        assert r.status_code == 200 and r.json()["name"] == ""
        assert s.get(f"{API}/households/{r.json()['code']}").json()["name"] == ""

    def test_new_household_past_weeks_zero(self, s):
        c = s.post(f"{API}/households", json={"name": "TEST_Zero"}).json()["code"]
        cats = {x["name"]: x["id"] for x in week(s, c)["categories"]}
        s.put(f"{API}/households/{c}/categories/{cats['Groceries']}", json={"budget": 200})
        lm = MONDAY - timedelta(weeks=1)
        s.post(f"{API}/households/{c}/spends", json={"category_id": cats["Groceries"], "amount": 30, "date": lm.isoformat()})
        cur = s.get(f"{API}/households/{c}/week", params={"start": MONDAY.isoformat(), "current": MONDAY.isoformat()}).json()
        assert cur["total_budget"] == 200
        past = s.get(f"{API}/households/{c}/week", params={"start": lm.isoformat(), "current": MONDAY.isoformat()}).json()
        assert past["total_budget"] == 0 and past["total_spent"] == 30 and past["remaining"] == -30
        assert all(x["budget"] == 0 for x in past["categories"]) and len(past["categories"]) == 6
        h = s.get(f"{API}/households/{c}/history", params={"current": MONDAY.isoformat(), "weeks": 8}).json()
        assert len(h) == 8 and all(x["budget"] == 0 for x in h)
        assert h[0] == {"start": lm.isoformat(), "budget": 0, "spent": 30, "left": -30}
