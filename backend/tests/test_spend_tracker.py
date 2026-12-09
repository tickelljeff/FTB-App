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
