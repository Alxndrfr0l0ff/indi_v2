"""
Індикативи — FastAPI мікросервіс
Порт: 8001  (налаштовується через .env → PORT)

Запуск:
    python main.py
    або
    uvicorn main:app --host 0.0.0.0 --port 8001
"""

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import uvicorn
import oracledb
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from collections import defaultdict
from contextlib import asynccontextmanager
import logging
import os
import json
import redis

from dotenv import load_dotenv
load_dotenv()

# ── Логування ─────────────────────────────────────────────────────────────────
# UnicodeEncodeError траплявся коли Oracle-помилка (наприклад після розриву
# з'єднання) містила "сирі" байти, які не влізають у cp1251 консолі Windows —
# і логування саме на цьому падало (Logging error), ламаючи обробку запиту.
# FileHandler з explicit encoding="utf-8" падати не може за визначенням —
# UTF-8 кодує будь-який Unicode codepoint. Для консолі (stderr) додатково
# reconfigure(errors="replace") — нестандартні байти заміняться на "?",
# замість краху.
import sys
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
    handlers=[
        logging.FileHandler("api.log", encoding="utf-8"),
        logging.StreamHandler(),
    ],
)
log = logging.getLogger("indicators")

# ── Oracle client ─────────────────────────────────────────────────────────────
oracledb.init_oracle_client(
    lib_dir=os.environ.get("ORACLE_CLIENT_PATH", r"C:\oracle\instantclient_19_26")
)

# ── DB engine ─────────────────────────────────────────────────────────────────
DB_URL = (
    f"oracle+oracledb://{os.environ['DB_USER']}:{os.environ['DB_PASSWORD']}"
    f"@{os.environ['DB_HOST']}:{os.environ.get('DB_PORT','1521')}/{os.environ['DB_SERVICE']}"
)
engine = create_engine(
    DB_URL,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    pool_timeout=30,
    pool_recycle=1800,
)

# ── Redis кеш ─────────────────────────────────────────────────────────────────
CACHE_TTL = int(os.environ.get("CACHE_TTL", 900))   # 15 хв за замовчуванням

try:
    rdb = redis.Redis.from_url(
        os.environ.get("REDIS_URL", "redis://localhost:6379/0"),
        decode_responses=True,
        socket_connect_timeout=2,
    )
    rdb.ping()
    log.info("Redis підключено")
except Exception as e:
    rdb = None
    log.warning(f"Redis недоступний, кешування вимкнено: {e}")


def cache_get(key: str):
    if rdb is None:
        return None
    try:
        v = rdb.get(key)
        return json.loads(v) if v else None
    except Exception:
        return None


def cache_set(key: str, value, ttl: int = CACHE_TTL):
    if rdb is None:
        return
    try:
        rdb.setex(key, ttl, json.dumps(value, default=str))
    except Exception:
        pass


def cache_flush_prefix(prefix: str):
    """Видаляє всі ключі кешу що починаються з prefix (для миттєвого оновлення після ручної правки)."""
    if rdb is None:
        return
    try:
        for key in rdb.scan_iter(f"{prefix}*"):
            rdb.delete(key)
    except Exception:
        pass


# ── FastAPI ───────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("Indicators service started")
    yield
    log.info("Indicators service stopped")


app = FastAPI(
    title="Індикативи API",
    version="2.0.0",
    docs_url="/docs",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "PATCH", "POST"],
    allow_headers=["*"],
)


# ── SQL helpers ───────────────────────────────────────────────────────────────
def _period_code() -> str:
    """'MMYYYY' поточного місяця сервера — для indicative/get_matr/expected.
    Завжди = поточний місяць, незалежно від діапазону дат запиту."""
    return datetime.now().strftime("%m%Y")  # напр. '052026'


def _date_columns(start: str, end: str) -> list[str]:
    """Список дат у форматі DD.MM.YYYY між start і end включно."""
    cur = datetime.strptime(start, "%d.%m.%Y")
    fin = datetime.strptime(end, "%d.%m.%Y")
    cols = []
    while cur <= fin:
        cols.append(cur.strftime("%d.%m.%Y"))
        cur += timedelta(days=1)
    return cols


def _build_pivot_query(start_date: str, end_date: str) -> tuple[str, str]:
    """Повертає (pivot_for_clause, select_clause) для динамічного PIVOT."""
    dates = _date_columns(start_date, end_date)
    pivot_for = ",\n            ".join(f"'{d}' AS \"{d}\"" for d in dates)
    select_cols = ", ".join(f'p."{d}"' for d in dates)
    return pivot_for, select_cols


def _totals_row_esv(columns: list, data: list) -> dict:
    """Рядок Σ для ESV — без матриці, Разом = Реал.факт."""
    sums: dict[str, Decimal] = defaultdict(Decimal)
    for row in data:
        for k, v in row.items():
            if k == "CODE" or v in (None, ""):
                continue
            try:
                sums[k] += Decimal(str(v))
            except (InvalidOperation, TypeError):
                pass

    totals = {k: sums.get(k) for k in columns}
    totals["CODE"] = "Σ (усього)"

    plan = sums.get("План")
    fact = sums.get("Реал.факт")
    exp  = sums.get("Очікувані за місяць")

    totals["Рівень виконання, %"] = (
        round(fact / plan * 100, 1) if plan else None
    )
    totals["Очік. рівень вик,%"] = (
        round(exp / plan * 100, 2) if plan else None
    )
    return totals


def _build_full_query(start_date: str, end_date: str) -> str:
    pivot_for, select_cols = _build_pivot_query(start_date, end_date)
    period = _period_code()  # поточний місяць сервера
    return f"""
    WITH base_data AS (
        SELECT
            CASE
                WHEN c_sti IN (1,13,4) THEN '13-08'
                WHEN (c_sti IN (14,5,20) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))<10) THEN '13-08'
                WHEN c_sti IN (3,6,10,16,21,11) THEN '13-05'
                WHEN (c_sti IN (5,20) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))=10) THEN '13-05'
                WHEN c_sti IN (2,7,8,12,17) THEN '13-06'
                WHEN c_sti IN (9,18) THEN '13-07'
                WHEN (c_sti IN (14,15) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))=10) THEN '13-03'
                ELSE '13-02'
            END code,
            TO_CHAR(date_accept, 'DD.MM.YYYY') AS date_str,
            SUM("ДБ") AS "ДБ"
        FROM (
            SELECT
                CASE
                    WHEN c_sti=19 AND kod NOT IN (SELECT tin FROM banks) THEN vova.c_sti(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))-900
                    WHEN c_sti=19 AND kod IN (SELECT tin FROM banks) THEN vova.c_sti(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))-900
                    ELSE c_sti
                END C_STI,
                (SELECT vb FROM etalon.e_ta00_vb_ndchet b WHERE SUBSTR(a.iban_b,12,4)=b.NDCHET) vb,
                a.shot "Платіж", kod "Код", mfo_a "МФО",
                ROUND(inpayment/100000,2) "ЗБ",
                ROUND(CASE
                    WHEN SUBSTR(a.iban_b,12,4) IN ('3130','3131','3132','3133','3332') THEN inpayment
                    WHEN SUBSTR(a.iban_b,12,4) IN ('3331','3333','3342') THEN inpayment*(1-b.percent)
                    ELSE 0
                END/100000,2) "ДБ",
                ROUND(CASE
                    WHEN SUBSTR(a.iban_b,12,4) IN ('3140','3141','3142','3341','3343') THEN inpayment
                    WHEN SUBSTR(a.iban_b,12,4) IN ('3331','3333','3342') THEN inpayment*b.percent
                    ELSE 0
                END/100000,2) "МБ",
                date_accept, name_client_count_a, name_assign
            FROM PAYMENT.R21CREDIT A
            LEFT OUTER JOIN (
                SELECT shot, percent
                FROM etalon.e_trend
                WHERE d_end > SYSDATE AND c_reg IN (9,99) AND type_pl=1 AND vb_rozm=50
            ) b ON a.shot=b.shot
            WHERE A.DATE_accept >= TO_DATE(:start_date,'DD.MM.YYYY')
            AND A.DATE_accept <= TO_DATE(:end_date,'DD.MM.YYYY')
            AND a.shot NOT IN (22030101,22012500,21081300,24060300,22070000,22080402,21081801,24010200,24061200,22012600,22013400,24062100)
            AND DB_CR=1
            AND (UPPER(NAME_ASSIGN) LIKE UPPER('%*;14_;%') OR UPPER(NAME_ASSIGN) LIKE UPPER('%*;117%') OR UPPER(NAME_ASSIGN) LIKE UPPER('%*;01C%'))
        )
        GROUP BY
            CASE
                WHEN c_sti IN (1,13,4) THEN '13-08'
                WHEN (c_sti IN (14,5,20) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))<10) THEN '13-08'
                WHEN c_sti IN (3,6,10,16,21,11) THEN '13-05'
                WHEN (c_sti IN (5,20) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))=10) THEN '13-05'
                WHEN c_sti IN (2,7,8,12,17) THEN '13-06'
                WHEN c_sti IN (9,18) THEN '13-07'
                WHEN (c_sti IN (14,15) AND LENGTH(REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1))=10) THEN '13-03'
                ELSE '13-02'
            END,
            date_accept
    ),
    pivoted_data AS (
        SELECT * FROM (
            SELECT code, date_str, "ДБ" FROM base_data
        )
        PIVOT (
            SUM("ДБ") FOR date_str IN (
                {pivot_for}
            )
        )
    )
    SELECT
        p.code,
        indicative('1','{period}',p.code)                                                  "План",
        round(calc_fact_vid(p.code),2)                                                   "Реал.факт",
        round(nvl(get_matr('{period}',p.code),0)/1000,2)                                  "Матриця",
        round(calc_fact_vid(p.code),2)+round(nvl(get_matr('{period}',p.code),0)/1000,2)   "Разом",
        round(calc_fact_vid(p.code),2)+round(nvl(get_matr('{period}',p.code),0)/1000,2)
            -indicative('1','{period}',p.code)                                             "Абсолютне відхилення",
        round(((round(calc_fact_vid(p.code),2)+round(nvl(get_matr('{period}',p.code),0)/1000,2))
            /indicative('1','{period}',p.code))*100,1)                                     "Рівень виконання, %",
        round(nvl(expected_rvn(p.code),0),2)                                             "Очікувані",
        round(nvl(expected_rvn(p.code),0),2)                                             "Очікувані за місяць",
        round(round(nvl(expected_rvn(p.code),0),2)/indicative(1,'{period}',p.code)*100,2) "Очік. рівень вик,%",
        {select_cols}
    FROM pivoted_data p
    ORDER BY p.code
    """


def _totals_row(columns: list, data: list) -> dict:
    """Рядок Σ з підсумками числових колонок."""
    sums: dict[str, Decimal] = defaultdict(Decimal)
    for row in data:
        for k, v in row.items():
            if k == "CODE" or v in (None, ""):
                continue
            try:
                sums[k] += Decimal(str(v))
            except (InvalidOperation, TypeError):
                pass

    totals = {k: sums.get(k) for k in columns}
    totals["CODE"] = "Σ (усього)"

    plan = sums.get("План")
    fact = sums.get("Реал.факт")
    matr = sums.get("Матриця")
    exp  = sums.get("Очікувані за місяць")

    totals["Рівень виконання, %"] = (
        round((fact + matr) / plan * 100, 1) if plan else None
    )
    totals["Очік. рівень вик,%"] = (
        round(exp / plan * 100, 2) if plan else None
    )
    return totals


# ── Ендпоінти ─────────────────────────────────────────────────────────────────

_LAST_REFRESH_KEY = "indicators:last_refresh"
_REFRESH_MIN_INTERVAL = 60  # секунд — не частіше разу на хвилину, щоб не навантажувати БД повторними кліками


def _refresh_daily_debtors():
    """
    Викликає D55.refresh_daily_debtors_alt — перераховує DAILY_DEBTORS_DATA
    і MONTH_EXEC зі свіжих даних tab2_rows. Раніше виконувалось вручну в SQL
    Developer; тепер викликається автоматично при відкритті вкладки.
    Throttle: не частіше ніж раз на _REFRESH_MIN_INTERVAL секунд (через Redis),
    щоб швидка зміна діапазону дат не запускала важку процедуру щоразу.
    """
    if rdb is not None:
        try:
            if rdb.get(_LAST_REFRESH_KEY):
                return  # вже оновлювали нещодавно
        except Exception:
            pass

    conn = engine.raw_connection()
    try:
        cur = conn.cursor()
        cur.callproc("D55.refresh_daily_debtors_alt")
        conn.commit()
        log.info("refresh_daily_debtors_alt: OK")
    except Exception as e:
        conn.rollback()
        log.error(f"refresh_daily_debtors_alt error: {e}")
        raise
    finally:
        cur.close()
        conn.close()

    if rdb is not None:
        try:
            rdb.setex(_LAST_REFRESH_KEY, _REFRESH_MIN_INTERVAL, "1")
        except Exception:
            pass


@app.get("/api/rows")
def get_rows(
    start_date: str = Query("01.05.2026", description="DD.MM.YYYY"),
    end_date:   str = Query("31.05.2026", description="DD.MM.YYYY"),
):
    """Індикативи з динамічним PIVOT по датах."""
    # Валідація
    try:
        datetime.strptime(start_date, "%d.%m.%Y")
        datetime.strptime(end_date,   "%d.%m.%Y")
    except ValueError:
        raise HTTPException(400, "Невірний формат дати. Використовуйте DD.MM.YYYY")

    # Перераховуємо DAILY_DEBTORS_DATA / MONTH_EXEC зі свіжого tab2_rows
    try:
        _refresh_daily_debtors()
    except Exception as e:
        # Не блокуємо показ даних якщо процедура впала — покажемо що є в кеші/БД
        log.error(f"Refresh failed, showing existing data: {e}")

    cache_key = f"rows:{start_date}:{end_date}"
    cached = cache_get(cache_key)
    if cached:
        log.info(f"Cache hit: {cache_key}")
        return cached

    log.info(f"DB query: rows {start_date}–{end_date}")
    sql = _build_full_query(start_date, end_date)

    try:
        conn = engine.raw_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, {"start_date": start_date, "end_date": end_date})
            columns = [d[0] for d in cur.description]
            rows    = [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()
            conn.close()
    except SQLAlchemyError as e:
        log.error(f"DB error: {e}")
        raise HTTPException(500, f"Помилка бази даних: {e}")

    rows.append(_totals_row(columns, rows))

    result = {"columns": columns, "data": rows}
    cache_set(cache_key, result, ttl=_REFRESH_MIN_INTERVAL)
    return result


@app.get("/api/debtors")
def get_debtors_all():
    """Всі боржники."""
    cached = cache_get("debtors:all")
    if cached:
        return cached

    try:
        with engine.connect() as conn:
            rows = conn.execute(text(
                "SELECT tin, name, shot, round(revenue_total,1) revenue_total, vid AS code "
                "FROM daily_debtors_data"
            )).fetchall()
            data = [dict(r._mapping) for r in rows]
    except Exception as e:
        raise HTTPException(500, str(e))

    result = {"columns": ["tin", "name", "shot", "revenue_total", "code"], "data": data}
    cache_set("debtors:all", result)
    return result


@app.get("/api/debtors/{code}")
def get_debtors_by_code(code: str):
    """Боржники по коду виду."""
    cache_key = f"debtors:{code}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    try:
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT tin, name, shot, round(revenue_total,1) revenue_total "
                     "FROM daily_debtors_data WHERE vid = :code"),
                {"code": code},
            ).fetchall()
            data = [dict(r._mapping) for r in rows]
    except Exception as e:
        raise HTTPException(500, str(e))

    result = {"columns": ["tin", "name", "shot", "revenue_total"], "data": data}
    cache_set(cache_key, result, ttl=300)
    return result


def _build_esv_query(start_date: str, end_date: str) -> str:
    """PIVOT запит по надходженнях ЄВ в рахунок погашення заборгованості."""
    pivot_for, select_cols = _build_pivot_query(start_date, end_date)
    period = _period_code()  # поточний місяць сервера
    return f"""
    WITH base_data AS (
        SELECT
            CASE
                WHEN sti IN (1,4,13) THEN '13-08'
                WHEN sti=14  AND LENGTH(TO_CHAR(tin))<=8 AND LENGTH(TO_CHAR(tin2))<=8 THEN '13-08'
                WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))<=8 AND LENGTH(TO_CHAR(tin2))<=8 THEN '13-08'
                WHEN sti=14  AND LENGTH(TO_CHAR(tin))>8  THEN '13-03'
                WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))>8  THEN '13-05'
                WHEN sti IN (3,21,6,16,10,11) THEN '13-05'
                WHEN sti IN (2,12,7,17,8)     THEN '13-06'
                WHEN sti IN (9,18)             THEN '13-07'
                WHEN sti IN (15)               THEN '13-03'
                ELSE '13-03'
            END code,
            TO_CHAR(date_accept, 'DD.MM.YYYY') AS date_str,
            SUM(ev) AS ev
        FROM (
            SELECT
                D55.GET_C_RAJ_KATTOG(a.idk) sti,
                a.*
            FROM (
                SELECT
                    (SELECT id_katottg FROM stsu.r21taxpay_u b
                     WHERE b.tin = REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1)) idk,
                    REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,1) tin,
                    REGEXP_SUBSTR(name_assign,'\\d{{6,10}}',1,2) tin2,
                    ROUND(inpayment/100000,2) ev,
                    date_accept,
                    client_count_b,
                    name_assign
                FROM PAYMENT.R21CREDIT_ev A
                WHERE A.DATE_accept >= TO_DATE(:start_date,'DD.MM.YYYY')
                AND   A.DATE_accept <= TO_DATE(:end_date,  'DD.MM.YYYY')
                AND   DB_CR = 1
                AND (
                    UPPER(NAME_ASSIGN) LIKE UPPER('%*;14_;%') OR
                    UPPER(NAME_ASSIGN) LIKE UPPER('%*;117%')  OR
                    UPPER(NAME_ASSIGN) LIKE UPPER('%*;01C%')
                )
            ) a
        )
        GROUP BY
            CASE
                WHEN sti IN (1,4,13) THEN '13-08'
                WHEN sti=14  AND LENGTH(TO_CHAR(tin))<=8 AND LENGTH(TO_CHAR(tin2))<=8 THEN '13-08'
                WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))<=8 AND LENGTH(TO_CHAR(tin2))<=8 THEN '13-08'
                WHEN sti=14  AND LENGTH(TO_CHAR(tin))>8  THEN '13-03'
                WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))>8  THEN '13-05'
                WHEN sti IN (3,21,6,16,10,11) THEN '13-05'
                WHEN sti IN (2,12,7,17,8)     THEN '13-06'
                WHEN sti IN (9,18)             THEN '13-07'
                WHEN sti IN (15)               THEN '13-03'
                ELSE '13-03'
            END,
            date_accept
    ),
    pivoted_data AS (
        SELECT * FROM (
            SELECT code, date_str, ev FROM base_data
        )
        PIVOT (
            SUM(ev) FOR date_str IN (
                {pivot_for}
            )
        )
    )
    SELECT
        p.code,
        indicative('2','{period}',p.code)                                "План",
        round(D55.vid_indicative_execution_ev(p.code),2)                 "Реал.факт",
        round(D55.vid_indicative_execution_ev(p.code),2)
            - indicative('2','{period}',p.code)                          "Абсолютне відхилення",
        round(D55.vid_indicative_execution_ev(p.code)
            / indicative('2','{period}',p.code) * 100, 1)               "Рівень виконання, %",
        round(nvl(expected_rvne(p.code),0),2)                           "Очікувані",
        round(nvl(expected_rvne(p.code),0),2)                           "Очікувані за місяць",
        round(nvl(expected_rvne(p.code),0)
              / indicative(2,'{period}',p.code) * 100, 2)               "Очік. рівень вик,%",
        {select_cols}
    FROM pivoted_data p
    ORDER BY p.code
    """


@app.get("/api/esv_rows")
def get_esv_rows(
    start_date: str = Query("01.05.2026", description="DD.MM.YYYY"),
    end_date:   str = Query("31.05.2026", description="DD.MM.YYYY"),
):
    """Надходження ЄВ в рахунок погашення заборгованості з PIVOT по датах."""
    try:
        datetime.strptime(start_date, "%d.%m.%Y")
        datetime.strptime(end_date,   "%d.%m.%Y")
    except ValueError:
        raise HTTPException(400, "Невірний формат дати. Використовуйте DD.MM.YYYY")

    cache_key = f"esv:{start_date}:{end_date}"
    cached = cache_get(cache_key)
    if cached:
        log.info(f"Cache hit: {cache_key}")
        return cached

    log.info(f"DB query: esv_rows {start_date}–{end_date}")
    sql = _build_esv_query(start_date, end_date)

    try:
        conn = engine.raw_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, {"start_date": start_date, "end_date": end_date})
            columns = [d[0] for d in cur.description]
            rows    = [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()
            conn.close()
    except SQLAlchemyError as e:
        log.error(f"DB error: {e}")
        raise HTTPException(500, f"Помилка бази даних: {e}")

    rows.append(_totals_row_esv(columns, rows))

    result = {"columns": columns, "data": rows}
    cache_set(cache_key, result)
    return result



@app.get("/api/esv_debtors/{code}")
def get_esv_debtors(code: str):
    """Деталізація боржників по ЄСВ для конкретного відділу."""
    cache_key = f"esv_debtors:{code}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    sql = """
        SELECT *
        FROM (
            SELECT
                CASE
                    WHEN sti IN (1,4,13) THEN '13-08'
                    WHEN sti=14  AND LENGTH(TO_CHAR(tin))<=8 THEN '13-08'
                    WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))<=8 THEN '13-08'
                    WHEN sti=14  AND LENGTH(TO_CHAR(tin))>8  THEN '13-03'
                    WHEN sti IN (5,20) AND LENGTH(TO_CHAR(tin))>8  THEN '13-05'
                    WHEN sti IN (3,21,6,16,10,11) THEN '13-05'
                    WHEN sti IN (2,12,7,17,8)     THEN '13-06'
                    WHEN sti IN (9,18)             THEN '13-07'
                    WHEN sti IN (15)               THEN '13-03'
                    ELSE '13-03'
                END viddil,
                a.*
            FROM (
                SELECT
                    D55.GET_C_RAJ_KATTOG(a.idk) sti,
                    a.*,
                    LEAST(borg, zg_rozp) pogash
                FROM (
                    SELECT
                        tin,
                        get_name(tin) name,
                        (SELECT id_katottg FROM stsu.r21taxpay_u b WHERE a.tin=b.tin) idk,
                        borg_pass_ev(tin, TRUNC(SYSDATE,'mm')) borg,
                        SUM(zagzbg_0)*(-1) zg_rozp
                    FROM dzk_zgborg_esv a
                    WHERE dateup >= TRUNC(SYSDATE,'mm')
                    AND   dateup <= TRUNC(SYSDATE+30,'mm')-1
                    AND   vid_host IN ('140','117','147')
                    AND   vb IN (70)
                    GROUP BY tin
                ) a
            ) a
        )
        WHERE viddil = :code
        ORDER BY zg_rozp DESC
    """

    try:
        conn = engine.raw_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, {"code": code})
            columns = [d[0].lower() for d in cur.description]
            rows    = [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()
            conn.close()
    except SQLAlchemyError as e:
        log.error(f"DB error esv_debtors: {e}")
        raise HTTPException(500, f"Помилка бази даних: {e}")

    result = {"columns": columns, "data": rows}
    cache_set(cache_key, result, ttl=300)
    return result



# ── exp_month: очікувані надходження ──────────────────────────────────────────

def _merge_exp_month():
    """MERGE pod_ker_full → exp_month, потім recalc похідних полів."""
    # Переконуємось що manual-колонки існують (на новий місяць після drop/create — додаємо знову)
    conn0 = engine.raw_connection()
    try:
        cur0 = conn0.cursor()
        for col in ("exp_db_manual", "exp_pp_manual", "exp_vat_manual"):
            try:
                cur0.execute(f"ALTER TABLE d55.exp_month ADD {col} NUMBER DEFAULT 0")
                conn0.commit()
            except Exception:
                conn0.rollback()  # колонка вже існує — ігноруємо
    finally:
        cur0.close()
        conn0.close()

    sql_merge = """
        MERGE INTO d55.exp_month e
        USING (
            -- ROW_NUMBER() дедуплікує по kod: якщо pod_ker_full має кілька рядків
            -- з однаковим kod (дублі/фан-аут), MERGE падав з ORA-30926
            -- ("unable to get a stable set of rows") — Oracle вимагає щонайбільше
            -- один рядок джерела на рядок цілі. Беремо детерміновано перший —
            -- якщо дублі справді мають РІЗНІ значення (не просто повтори),
            -- варто розібратись чому в pod_ker_full дублікати по kod.
            SELECT kod, f_borg_pnp, f_borg_vat, s_ball_ea
            FROM (
                SELECT kod, f_borg_pnp, f_borg_vat, s_ball_ea,
                       ROW_NUMBER() OVER (PARTITION BY kod ORDER BY kod) AS rn
                FROM pod_ker_full
                WHERE kod <> 100002454
            )
            WHERE rn = 1
        ) p ON (e.tin = p.kod)
        WHEN MATCHED THEN UPDATE SET
            e.exp_pp  = GREATEST(NVL(e.f_pp,  0), NVL(p.f_borg_pnp / 1000, 0)),
            e.exp_vat = GREATEST(NVL(e.f_vat, 0), NVL(p.f_borg_vat / 1000, 0)),
            e.ea      = p.s_ball_ea
    """
    # Оновлюємо факт з tab2_rows одним проходом (MERGE з агрегованим підзапитом)
    # замість 3 окремих корелейтед-підзапитів на кожен з ~23000 рядків — це і викликало зависання
    sql_update_fact = """
        MERGE INTO d55.exp_month e
        USING (
            SELECT
                r.SPLATP2DM_TIN AS tin,
                ROUND(SUM(
                    CASE WHEN r.SPLATP2DM_VB=85 AND r.TA00PA_VID_HOST IN ('101','140','141','142','145','147','117','01C','242')
                         THEN r.TA00PA_VAL_ZAGZBG_0 * NVL(p.percent, 0)
                         WHEN r.SPLATP2DM_VB=30 AND r.TA00PA_VID_HOST IN ('101','140','141','142','145','147','117','01C','242')
                         THEN r.TA00PA_VAL_ZAGZBG_0
                         ELSE 0 END
                ) / 1000 * -1, 1) AS f_db_calc,
                ROUND(SUM(
                    CASE WHEN r.SPLATP2DM_VB=85 AND r.TA00PA_VID_HOST IN ('101','140','141','142','145','147','117','01C','242')
                              AND SUBSTR(TO_CHAR(r.SPLATP2DM_SHOT),1,4)='1102'
                         THEN r.TA00PA_VAL_ZAGZBG_0 * NVL(p.percent, 0)
                         ELSE 0 END
                ) / 1000 * -1, 1) AS f_pp_calc,
                ROUND(SUM(
                    CASE WHEN r.TA00PA_VID_HOST IN ('101','140','141','142','145','147','117','01C','242')
                              AND SUBSTR(TO_CHAR(r.SPLATP2DM_SHOT),1,6)='140101'
                         THEN r.TA00PA_VAL_ZAGZBG_0
                         ELSE 0 END
                ) / 1000 * -1, 1) AS f_vat_calc
            FROM tab2_rows r
            -- Замість виклику percent(30, shot, 1) для кожного рядка (16000 окремих
            -- запитів до e_trend) робимо ОДИН JOIN — Oracle сам оптимізує приєднання
            LEFT JOIN etalon.e_trend p
                   ON p.shot = r.SPLATP2DM_SHOT
                  AND p.vb_rozm = 30
                  AND p.type_pl = 1
                  AND p.c_reg IN (9, 99)
                  AND p.d_end > SYSDATE
            WHERE r.TA00PA_DATEUP >= TRUNC(SYSDATE, 'MM')
              AND r.TA00PA_DATEUP <= LAST_DAY(SYSDATE)
            GROUP BY r.SPLATP2DM_TIN
        ) t ON (e.tin = t.tin)
        WHEN MATCHED THEN UPDATE SET
            e.f_db  = t.f_db_calc,
            e.f_pp  = t.f_pp_calc,
            e.f_vat = t.f_vat_calc
    """

    sql_recalc = [
        sql_update_fact,
        "UPDATE d55.exp_month SET exp_pp  = GREATEST(NVL(f_pp,0),  NVL(exp_pp,0),  NVL(exp_pp_manual,0))",
        "UPDATE d55.exp_month SET exp_vat = GREATEST(NVL(f_vat,0), NVL(exp_vat,0), NVL(exp_vat_manual,0))",
        # exp_db враховує: факт, суму ПП+ПДВ, і ручне введення "інше по ДБ"
        "UPDATE d55.exp_month SET exp_db  = GREATEST(NVL(f_db,0), NVL(exp_pp,0) + NVL(exp_vat,0), NVL(exp_db_manual,0))",
        "UPDATE d55.exp_month SET rev_rem_db  = CASE WHEN NVL(exp_db,0)  - NVL(f_db,0)  > 0 THEN NVL(exp_db,0)  - NVL(f_db,0)  ELSE 0 END",
        "UPDATE d55.exp_month SET rev_rem_pp  = CASE WHEN NVL(exp_pp,0)  - NVL(f_pp,0)  > 0 THEN NVL(exp_pp,0)  - NVL(f_pp,0)  ELSE 0 END",
        "UPDATE d55.exp_month SET rev_rem_vat = CASE WHEN NVL(exp_vat,0) - NVL(f_vat,0) > 0 THEN NVL(exp_vat,0) - NVL(f_vat,0) ELSE 0 END",
    ]
    conn = engine.raw_connection()
    try:
        cur = conn.cursor()
        cur.execute("""
            SELECT kod, COUNT(*) cnt FROM pod_ker_full
            WHERE kod <> 100002454
            GROUP BY kod HAVING COUNT(*) > 1
        """)
        dups = cur.fetchall()
        if dups:
            log.warning(
                "exp_month: pod_ker_full має %d дубльованих kod (приклади: %s) — "
                "MERGE бере перший рядок детерміновано, але варто перевірити "
                "джерело, чому там дублікати.",
                len(dups), dups[:5],
            )
        cur.execute(sql_merge)
        for s in sql_recalc:
            cur.execute(s)
        conn.commit()
        log.info("exp_month MERGE+RECALC done")
    except Exception as e:
        conn.rollback()
        log.error(f"exp_month merge error: {e}")
        raise
    finally:
        cur.close()
        conn.close()


@app.get("/api/exp_month")
def get_exp_month(
    ea_min:   float | None = Query(None, description="Мін. бали ЕА"),
    ea_max:   float | None = Query(None, description="Макс. бали ЕА"),
    stan:     str   | None = Query(None, description="Стан платника (c_stan), через кому"),
):
    """
    Зведені очікувані надходження по відділах з exp_month.
    При кожному виклику оновлює exp_month через MERGE з pod_ker_full.
    """
    cache_key = f"exp_month:summary:{ea_min}:{ea_max}:{stan}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    try:
        _merge_exp_month()
    except Exception as e:
        raise HTTPException(500, f"Помилка оновлення exp_month: {e}")

    where_parts = []
    if ea_min is not None:
        where_parts.append(f"ea >= {ea_min}")
    if ea_max is not None:
        where_parts.append(f"ea <= {ea_max}")
    if stan:
        stan_list = ",".join(f"\'{s.strip()}\'" for s in stan.split(","))
        where_parts.append(f"stan IN ({stan_list})")
    where_clause = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""

    sql = f"""
        SELECT
            NVL(vid, \'—\') AS code,
            COUNT(*)                              AS cnt,
            ROUND(SUM(NVL(borg,    0)), 1)        AS borg,
            ROUND(SUM(NVL(borg_pp, 0)), 1)        AS borg_pp,
            ROUND(SUM(NVL(borg_vat,0)), 1)        AS borg_vat,
            ROUND(SUM(NVL(f_db,    0)), 1)        AS f_db,
            ROUND(SUM(NVL(f_pp,    0)), 1)        AS f_pp,
            ROUND(SUM(NVL(f_vat,   0)), 1)        AS f_vat,
            ROUND(SUM(NVL(exp_db,  0)), 1)        AS exp_db,
            ROUND(SUM(NVL(exp_pp,  0)), 1)        AS exp_pp,
            ROUND(SUM(NVL(exp_vat, 0)), 1)        AS exp_vat,
            ROUND(SUM(NVL(rev_rem_db,  0)), 1)    AS rev_rem_db,
            ROUND(SUM(NVL(rev_rem_pp,  0)), 1)    AS rev_rem_pp,
            ROUND(SUM(NVL(rev_rem_vat, 0)), 1)    AS rev_rem_vat
        FROM d55.exp_month
        {where_clause}
        GROUP BY vid
        ORDER BY vid
    """

    try:
        conn = engine.raw_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql)
            columns = [d[0].lower() for d in cur.description]
            rows    = [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()
            conn.close()
    except SQLAlchemyError as e:
        log.error(f"DB error exp_month: {e}")
        raise HTTPException(500, f"Помилка бази даних: {e}")

    if rows:
        totals = {"code": "Σ (усього)", "cnt": sum(r["cnt"] for r in rows)}
        for col in ["borg","borg_pp","borg_vat","f_db","f_pp","f_vat",
                    "exp_db","exp_pp","exp_vat","rev_rem_db","rev_rem_pp","rev_rem_vat"]:
            totals[col] = round(sum((r.get(col) or 0) for r in rows), 1)
        rows.append(totals)

    result = {"columns": columns, "data": rows}
    cache_set(cache_key, result, ttl=60)
    return result


@app.get("/api/exp_month/{vid}")
def get_exp_month_detail(
    vid:    str,
    ea_min: float | None = Query(None),
    ea_max: float | None = Query(None),
    stan:   str   | None = Query(None),
    sort_by: str  = Query("exp_db", description="Поле сортування"),
    sort_dir: str = Query("desc",   description="asc або desc"),
    page:   int   = Query(0,        description="Сторінка (0-based)"),
    page_size: int = Query(100,     description="Рядків на сторінку"),
):
    """Деталізація платників по відділу з exp_month. Пагінація, сортування."""
    cache_key = f"exp_month:detail:{vid}:{ea_min}:{ea_max}:{stan}:{sort_by}:{sort_dir}:{page}:{page_size}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    # Дозволені поля для сортування (захист від SQL injection)
    allowed_sort = {"borg","borg_pp","borg_vat","f_db","f_pp","f_vat",
                    "exp_db","exp_pp","exp_vat","rev_rem_db","rev_rem_pp","rev_rem_vat","ea","stan","name","tin"}
    sort_col = sort_by if sort_by in allowed_sort else "exp_db"
    sort_dir_sql = "ASC" if sort_dir.lower() == "asc" else "DESC"

    where_parts = ["NVL(vid, \'—\') = :vid"]
    params: dict = {"vid": vid, "offset": page * page_size, "page_size": page_size}
    if ea_min is not None:
        where_parts.append(f"ea >= {ea_min}")
    if ea_max is not None:
        where_parts.append(f"ea <= {ea_max}")
    if stan:
        stan_list = ",".join(f"\'{s.strip()}\'" for s in stan.split(","))
        where_parts.append(f"stan IN ({stan_list})")
    where_clause = "WHERE " + " AND ".join(where_parts)

    # Окремий запит для підрахунку загальної кількості
    sql_count = f"SELECT COUNT(*) FROM d55.exp_month {where_clause}"

    sql = f"""
        SELECT * FROM (
            SELECT
                tin, name, stan, ea, pk,
                ROUND(NVL(borg,    0), 1) AS borg,
                ROUND(NVL(borg_pp, 0), 1) AS borg_pp,
                ROUND(NVL(borg_vat,0), 1) AS borg_vat,
                ROUND(NVL(f_db,    0), 1) AS f_db,
                ROUND(NVL(f_pp,    0), 1) AS f_pp,
                ROUND(NVL(f_vat,   0), 1) AS f_vat,
                ROUND(NVL(exp_db,  0), 1) AS exp_db,
                ROUND(NVL(exp_pp,  0), 1) AS exp_pp,
                ROUND(NVL(exp_vat, 0), 1) AS exp_vat,
                ROUND(NVL(rev_rem_db,  0), 1) AS rev_rem_db,
                ROUND(NVL(rev_rem_pp,  0), 1) AS rev_rem_pp,
                ROUND(NVL(rev_rem_vat, 0), 1) AS rev_rem_vat
            FROM d55.exp_month
            {where_clause}
            ORDER BY {sort_col} {sort_dir_sql} NULLS LAST
        )
        OFFSET :offset ROWS FETCH NEXT :page_size ROWS ONLY
    """

    try:
        conn = engine.raw_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql_count, {"vid": vid})
            total = cur.fetchone()[0]
            cur.execute(sql, params)
            columns = [d[0].lower() for d in cur.description]
            rows    = [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()
            conn.close()
    except SQLAlchemyError as e:
        log.error(f"DB error exp_month detail: {e}")
        raise HTTPException(500, f"Помилка бази даних: {e}")

    result = {
        "columns": columns,
        "data": rows,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total + page_size - 1) // page_size,
    }
    cache_set(cache_key, result, ttl=60)
    return result


# ── Ручне редагування очікуваних сум ──────────────────────────────────────────

class ExpManualUpdate(BaseModel):
    tin:   int | str   # Oracle NUMBER повертається як int — приймаємо обидва типи
    field: str    # "exp_db" | "exp_pp" | "exp_vat"
    value: float  # додатнє число, валідується pydantic-ом (float сам відхилить літери)


ALLOWED_MANUAL_FIELDS = {
    "exp_db":  "exp_db_manual",
    "exp_pp":  "exp_pp_manual",
    "exp_vat": "exp_vat_manual",
}


@app.patch("/api/exp_month/manual")
def update_exp_month_manual(body: ExpManualUpdate):
    """
    Ручне внесення очікуваної суми по платнику (exp_db / exp_pp / exp_vat).
    Значення зберігається в окрему *_manual колонку і бере участь в GREATEST()
    при наступному автоматичному перерахунку (через _merge_exp_month).
    """
    if body.field not in ALLOWED_MANUAL_FIELDS:
        raise HTTPException(400, f"Недопустиме поле: {body.field}. Дозволено: {list(ALLOWED_MANUAL_FIELDS)}")
    if body.value < 0:
        raise HTTPException(400, "Значення має бути не менше 0")

    manual_col = ALLOWED_MANUAL_FIELDS[body.field]
    result_col = body.field  # exp_db / exp_pp / exp_vat
    tin_value = int(body.tin)  # нормалізуємо до числа — колонка tin в Oracle є NUMBER

    conn = engine.raw_connection()
    try:
        cur = conn.cursor()
        # Записуємо ручне значення
        cur.execute(
            f"UPDATE d55.exp_month SET {manual_col} = :v WHERE tin = :tin",
            {"v": body.value, "tin": tin_value},
        )
        if cur.rowcount == 0:
            conn.rollback()
            raise HTTPException(404, f"Платника з ІПН {tin_value} не знайдено в exp_month")

        # Одразу перераховуємо результуюче поле через GREATEST (без чекання наступного MERGE)
        cur.execute(
            f"UPDATE d55.exp_month SET {result_col} = GREATEST(NVL({result_col},0), NVL({manual_col},0)) WHERE tin = :tin",
            {"tin": tin_value},
        )
        if result_col in ("exp_pp", "exp_vat"):
            cur.execute(
                "UPDATE d55.exp_month SET exp_db = GREATEST(NVL(f_db,0), NVL(exp_pp,0)+NVL(exp_vat,0), NVL(exp_db_manual,0)) WHERE tin = :tin",
                {"tin": tin_value},
            )
        cur.execute(
            "UPDATE d55.exp_month SET "
            "rev_rem_db  = CASE WHEN NVL(exp_db,0)  - NVL(f_db,0)  > 0 THEN NVL(exp_db,0)  - NVL(f_db,0)  ELSE 0 END, "
            "rev_rem_pp  = CASE WHEN NVL(exp_pp,0)  - NVL(f_pp,0)  > 0 THEN NVL(exp_pp,0)  - NVL(f_pp,0)  ELSE 0 END, "
            "rev_rem_vat = CASE WHEN NVL(exp_vat,0) - NVL(f_vat,0) > 0 THEN NVL(exp_vat,0) - NVL(f_vat,0) ELSE 0 END "
            "WHERE tin = :tin",
            {"tin": tin_value},
        )
        conn.commit()
    except HTTPException:
        raise
    except Exception as e:
        conn.rollback()
        log.error(f"Manual update error: {e}")
        raise HTTPException(500, f"Помилка оновлення: {e}")
    finally:
        cur.close()
        conn.close()

    # Скидаємо кеш exp_month — щоб зміна одразу відобразилась
    try:
        cache_flush_prefix("exp_month:")
    except Exception:
        pass

    return {"ok": True, "tin": tin_value, "field": body.field, "value": body.value}



def flush_cache():
    """Очистити весь Redis кеш."""
    if rdb:
        rdb.flushdb()
        return {"status": "cache cleared"}
    return {"status": "redis not connected"}


@app.get("/api/health")
def health():
    """Перевірка стану сервісу."""
    db_ok = False
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1 FROM DUAL"))
        db_ok = True
    except Exception as e:
        log.error(f"Health DB error: {e}")

    redis_ok = False
    if rdb:
        try:
            rdb.ping()
            redis_ok = True
        except Exception:
            pass

    status = "healthy" if db_ok else "unhealthy"
    code   = 200 if db_ok else 500
    return JSONResponse(
        status_code=code,
        content={
            "status":    status,
            "database":  "connected" if db_ok else "disconnected",
            "redis":     "connected" if redis_ok else "disconnected",
            "timestamp": datetime.now().isoformat(),
        },
    )


# ── Запуск ────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", 8001)),
        workers=int(os.environ.get("WORKERS", 1)),
        reload=False,
    )
