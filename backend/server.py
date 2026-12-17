import asyncio
import secrets
import string
from contextlib import suppress
from fastapi import FastAPI, APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, IndexModel
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import uuid
from datetime import datetime, timezone, date, timedelta


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

INDEXES: dict[str, list[IndexModel]] = {
    "households": [IndexModel([("code", ASCENDING)], name="code", unique=True)],
    "categories": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("household", ASCENDING), ("order", ASCENDING)], name="household_order"),
    ],
    "spends": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("household", ASCENDING), ("date", ASCENDING)], name="household_date"),
    ],
    "week_budgets": [IndexModel([("household", ASCENDING), ("start", ASCENDING)], name="household_start", unique=True)],
}

BASE_CATEGORIES = ["Groceries", "Fuel", "Entertainment", "Dining Out", "Snacks", "Other"]
CODE_ALPHABET = string.ascii_uppercase + string.digits


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api_router = APIRouter(prefix="/api")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Category(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    household: str
    name: str
    budget: float = 0
    order: int = 0


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    budget: float = Field(default=0, ge=0)


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    budget: Optional[float] = Field(default=None, ge=0)


class Spend(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    household: str
    category_id: str
    amount: float
    note: str = ""
    by: str = ""
    date: str  # YYYY-MM-DD (local date of the spend)
    created_at: str = Field(default_factory=now_iso)


class SpendIn(BaseModel):
    category_id: str
    amount: float = Field(gt=0)
    note: str = Field(default="", max_length=100)
    by: str = Field(default="", max_length=20)
    date: date


async def get_household(code: str) -> str:
    code = code.upper()
    if not await db.households.find_one({"code": code}, {"_id": 0}):
        raise HTTPException(404, "Household code not found")
    return code


class HouseholdIn(BaseModel):
    name: str = Field(default="", max_length=40)


@api_router.post("/households")
async def create_household(body: Optional[HouseholdIn] = None):
    for _ in range(10):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not await db.households.find_one({"code": code}):
            break
    name = body.name.strip() if body else ""
    await db.households.insert_one({"code": code, "name": name, "created_at": now_iso()})
    cats = [Category(household=code, name=n, order=i).model_dump() for i, n in enumerate(BASE_CATEGORIES)]
    await db.categories.insert_many(cats)
    return {"code": code, "name": name}


@api_router.get("/households/{code}")
async def check_household(code: str):
    code = await get_household(code)
    hh = await db.households.find_one({"code": code}, {"_id": 0})
    return {"code": code, "name": hh.get("name", "")}


@api_router.put("/households/{code}")
async def rename_household(code: str, body: HouseholdIn):
    code = await get_household(code)
    await db.households.update_one({"code": code}, {"$set": {"name": body.name.strip()}})
    return {"code": code, "name": body.name.strip()}


@api_router.get("/households/{code}/week")
async def week_view(code: str, start: date, current: Optional[date] = None):
    """`current` = the client's current week Monday. The current week's budgets are snapshotted on every
    fetch so past weeks keep the budgets they had; past weeks without a snapshot have a $0 budget
    (no accurate record exists for them, e.g. weeks before the household was created)."""
    code = await get_household(code)
    end = start + timedelta(days=6)
    cats = [Category(**c) for c in await db.categories.find({"household": code}, {"_id": 0}).sort("order", 1).to_list(200)]
    spends = [Spend(**s) for s in await db.spends.find(
        {"household": code, "date": {"$gte": start.isoformat(), "$lte": end.isoformat()}}, {"_id": 0}
    ).sort([("date", -1), ("created_at", -1)]).to_list(2000)]
    server_monday = datetime.now(timezone.utc).date() - timedelta(days=datetime.now(timezone.utc).weekday())
    if current and start == current and abs((current - server_monday).days) <= 7:  # ignore phones with a wrong clock
        await db.week_budgets.update_one(
            {"household": code, "start": start.isoformat()},
            {"$set": {"categories": [{"id": c.id, "name": c.name, "budget": c.budget} for c in cats], "updated_at": now_iso()}},
            upsert=True,
        )
    elif current and start < current:
        snap = await db.week_budgets.find_one({"household": code, "start": start.isoformat()}, {"_id": 0})
        if snap:
            live = {c.id: c for c in cats}
            snap_ids = {c["id"] for c in snap["categories"]}
            used = {s.category_id for s in spends}
            cats = [
                Category(household=code, id=c["id"], name=live[c["id"]].name if c["id"] in live else c["name"],
                         budget=c["budget"], order=i)
                for i, c in enumerate(snap["categories"])
            ] + [c.model_copy(update={"budget": 0}) for c in live.values() if c.id in used and c.id not in snap_ids]
        else:
            cats = [c.model_copy(update={"budget": 0}) for c in cats]
    totals: dict[str, float] = {}
    for s in spends:
        totals[s.category_id] = totals.get(s.category_id, 0) + s.amount
    total_budget = sum(c.budget for c in cats)
    total_spent = sum(totals.get(c.id, 0) for c in cats)
    hh = await db.households.find_one({"code": code}, {"_id": 0})
    return {
        "household_name": hh.get("name", ""),
        "start": start.isoformat(),
        "end": end.isoformat(),
        "total_budget": round(total_budget, 2),
        "total_spent": round(total_spent, 2),
        "remaining": round(total_budget - total_spent, 2),
        "categories": [{**c.model_dump(exclude={"household"}), "spent": round(totals.get(c.id, 0), 2)} for c in cats],
        "spends": [s.model_dump(exclude={"household"}) for s in spends],
    }


@api_router.post("/households/{code}/categories")
async def add_category(code: str, body: CategoryIn):
    code = await get_household(code)
    count = await db.categories.count_documents({"household": code})
    cat = Category(household=code, name=body.name.strip(), budget=body.budget, order=count)
    await db.categories.insert_one(cat.model_dump())
    return cat.model_dump(exclude={"household"})


@api_router.put("/households/{code}/categories/{cat_id}")
async def update_category(code: str, cat_id: str, body: CategoryUpdate):
    code = await get_household(code)
    changes = {k: (v.strip() if isinstance(v, str) else v) for k, v in body.model_dump().items() if v is not None}
    res = await db.categories.update_one({"household": code, "id": cat_id}, {"$set": changes})
    if res.matched_count == 0:
        raise HTTPException(404, "Category not found")
    return {"ok": True}


@api_router.delete("/households/{code}/categories/{cat_id}")
async def delete_category(code: str, cat_id: str):
    code = await get_household(code)
    res = await db.categories.delete_one({"household": code, "id": cat_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Category not found")
    await db.spends.delete_many({"household": code, "category_id": cat_id})
    return {"ok": True}


@api_router.post("/households/{code}/spends")
async def add_spend(code: str, body: SpendIn):
    code = await get_household(code)
    if not await db.categories.find_one({"household": code, "id": body.category_id}):
        raise HTTPException(400, "Unknown category")
    spend = Spend(household=code, category_id=body.category_id, amount=round(body.amount, 2),
                  note=body.note.strip(), by=body.by.strip(), date=body.date.isoformat())
    await db.spends.insert_one(spend.model_dump())
    return spend.model_dump(exclude={"household"})


@api_router.put("/households/{code}/spends/{spend_id}")
async def update_spend(code: str, spend_id: str, body: SpendIn):
    code = await get_household(code)
    if not await db.categories.find_one({"household": code, "id": body.category_id}):
        raise HTTPException(400, "Unknown category")
    res = await db.spends.update_one({"household": code, "id": spend_id}, {"$set": {
        "category_id": body.category_id, "amount": round(body.amount, 2), "note": body.note.strip(),
        "by": body.by.strip(), "date": body.date.isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(404, "Spend not found")
    return {"ok": True}


@api_router.get("/households/{code}/history")
async def history(code: str, current: date, weeks: int = Query(12, ge=1, le=52)):
    """Past weeks (excluding `current` week start), newest first. Budget = that week's saved snapshot, else $0 (no accurate record)."""
    code = await get_household(code)
    first = current - timedelta(weeks=weeks)
    snaps = {
        w["start"]: sum(c["budget"] for c in w["categories"])
        for w in await db.week_budgets.find(
            {"household": code, "start": {"$gte": first.isoformat(), "$lt": current.isoformat()}}, {"_id": 0}
        ).to_list(100)
    }
    rows = await db.spends.find(
        {"household": code, "date": {"$gte": first.isoformat(), "$lt": current.isoformat()}}, {"_id": 0, "date": 1, "amount": 1}
    ).to_list(10000)
    spent: dict[str, float] = {}
    for r in rows:
        d = date.fromisoformat(r["date"])
        wk = (d - timedelta(days=d.weekday())).isoformat()
        spent[wk] = spent.get(wk, 0) + r["amount"]
    out = []
    for i in range(1, weeks + 1):
        wk = (current - timedelta(weeks=i)).isoformat()
        s = round(spent.get(wk, 0), 2)
        b = snaps.get(wk, 0)
        out.append({"start": wk, "budget": round(b, 2), "spent": s, "left": round(b - s, 2)})
    return out


@api_router.delete("/households/{code}/spends/{spend_id}")
async def delete_spend(code: str, spend_id: str):
    code = await get_household(code)
    res = await db.spends.delete_one({"household": code, "id": spend_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Spend not found")
    return {"ok": True}


app.include_router(api_router)

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("ftb")


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    # Full details go to the log (docker compose logs backend); the client only sees a generic message.
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Server error, please try again"})


# CORS is only needed when the web app is served from a different address than the API.
# Self-hosted setup serves both from one address (nginx), so CORS_ORIGINS is normally left unset.
# Example: CORS_ORIGINS="https://ftb-pc.tailnet.ts.net,http://localhost:8081"
cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
if cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type"],
    )


@app.on_event("startup")
async def start_index_build():
    app.state.index_task = asyncio.create_task(ensure_indexes())


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
