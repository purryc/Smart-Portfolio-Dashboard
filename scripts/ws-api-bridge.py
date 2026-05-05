#!/usr/bin/env python3
from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
from typing import Any


def emit(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, default=lambda value: getattr(value, "__dict__", str(value))))


def load_ws_api():
    try:
        from ws_api import WealthsimpleAPI, WSAPISession  # type: ignore
        return WealthsimpleAPI, WSAPISession
    except ImportError:
        emit({"ok": False, "code": "missing_dependency", "error": "Python package ws-api is not installed. Run: pip install ws-api"})
        sys.exit(0)


def session_text(session: Any) -> str:
    if isinstance(session, str):
        return session
    if hasattr(session, "to_json"):
        return session.to_json()
    return json.dumps(session, default=lambda value: getattr(value, "__dict__", str(value)))


def save_session(session_file: str, session: Any, _username: str | None = None) -> None:
    directory = os.path.dirname(session_file)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(session_file, "w", encoding="utf-8") as handle:
        handle.write(session_text(session))


def build_api(args: argparse.Namespace):
    WealthsimpleAPI, WSAPISession = load_ws_api()
    if not os.path.exists(args.session_file):
        emit({"ok": False, "code": "not_authenticated", "error": "No Wealthsimple session file exists. Run --action login first."})
        sys.exit(0)
    with open(args.session_file, "r", encoding="utf-8") as handle:
        session = WSAPISession.from_json(handle.read())
    return WealthsimpleAPI.from_token(session, lambda sess, uname=None: save_session(args.session_file, sess, uname), args.username)


def amount(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.replace("$", "").replace(",", "").strip())
        except ValueError:
            return None
    if isinstance(value, dict):
        if "amount" in value:
            return amount(value["amount"])
        if "cents" in value:
            return float(value["cents"]) / 100
    return None


def call(api: Any, names: list[str], *args: Any) -> Any:
    for name in names:
        method = getattr(api, name, None)
        if callable(method):
            return method(*args)
    return []


def accounts(api: Any) -> list[Any]:
    return list(call(api, ["get_accounts", "accounts"]) or [])


def symbol(api: Any, security_id: str | None) -> str | None:
    if not security_id:
        return None
    try:
        data = api.get_security_market_data(security_id)
        stock = data.get("stock", {}) if isinstance(data, dict) else {}
        return stock.get("symbol")
    except Exception:
        return None


def holdings(api: Any, account_rows: list[Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    try:
        for pos in call(api, ["get_identity_positions", "get_positions"]) or []:
            security = pos.get("security", {}) if isinstance(pos, dict) else {}
            security_id = security.get("id")
            rows.append({
                **pos,
                "ticker": pos.get("ticker") or pos.get("symbol") or symbol(api, security_id) or security_id,
                "shares": amount(pos.get("shares") or pos.get("quantity") or pos.get("stockQuantity") or pos.get("balance")) or 0,
                "costBasis": pos.get("costBasis") or pos.get("bookValue") or pos.get("averagePrice"),
                "marketValue": pos.get("marketValue") or pos.get("totalValue") or pos.get("marketBookValue"),
            })
    except Exception:
        pass

    for account in account_rows:
        account_id = account.get("id") if isinstance(account, dict) else None
        if not account_id:
            continue
        try:
            balances = call(api, ["get_account_balances"], account_id) or {}
            for security_id, quantity in balances.items():
                if security_id in {"sec-c-cad", "sec-c-usd"}:
                    continue
                rows.append({
                    "accountId": account_id,
                    "accountName": account.get("description") or account.get("name"),
                    "ticker": symbol(api, security_id) or security_id,
                    "shares": amount(quantity) or 0,
                    "currency": account.get("currency") or "CAD",
                })
        except Exception:
            pass
    return rows


def activities(api: Any, account_rows: list[Any]) -> list[Any]:
    rows: list[Any] = []
    for account in account_rows:
        account_id = account.get("id") if isinstance(account, dict) else None
        if not account_id:
            continue
        try:
            for item in call(api, ["get_activities", "get_account_activities"], account_id) or []:
                if isinstance(item, dict):
                    item["accountId"] = account_id
                rows.append(item)
        except Exception:
            pass
    return rows


def history(api: Any, account_rows: list[Any]) -> list[Any]:
    rows: list[Any] = []
    try:
        ids = [item.get("id") for item in account_rows if isinstance(item, dict) and item.get("id")]
        rows.extend(call(api, ["get_identity_historical_financials"], ids) or [])
    except Exception:
        pass
    for account in account_rows:
        account_id = account.get("id") if isinstance(account, dict) else None
        if not account_id:
            continue
        try:
            rows.extend(call(api, ["get_account_historical_financials"], account_id, account.get("currency") or "CAD") or [])
        except Exception:
            pass
    return rows


def dividends(activity_rows: list[Any]) -> list[Any]:
    return [
        item for item in activity_rows
        if "DIV" in str(item.get("type", "")).upper() or "dividend" in str(item.get("description", "")).lower()
    ]


def do_login(args: argparse.Namespace) -> None:
    WealthsimpleAPI, _ = load_ws_api()
    username = args.username or input("Wealthsimple username: ").strip()
    password = args.password or getpass.getpass("Wealthsimple password: ")
    otp = args.otp or input("TOTP code (blank if not required): ").strip() or None
    try:
        session = WealthsimpleAPI.login(username, password, otp, persist_session_fct=lambda sess, uname=None: save_session(args.session_file, sess, uname))
        if session is not None:
            save_session(args.session_file, session, username)
        emit({"ok": True, "message": "Login successful."})
    except Exception as exc:
        message = str(exc)
        emit({"ok": False, "code": "otp_required" if "otp" in message.lower() or "mfa" in message.lower() else "login_failed", "error": message or "Login failed."})


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--action", choices=["login", "accounts", "holdings", "activities", "dividends", "history", "status", "sync"], required=True)
    parser.add_argument("--username")
    parser.add_argument("--password")
    parser.add_argument("--otp")
    parser.add_argument("--session-file", default=os.path.join(os.path.expanduser("~"), ".dividend-dashboard", "wealthsimple-session.json"))
    args = parser.parse_args()

    if args.action == "login":
        do_login(args)
        return
    if args.action == "status":
        emit({"ok": os.path.exists(args.session_file), "authenticated": os.path.exists(args.session_file), "sessionFile": args.session_file})
        return

    api = build_api(args)
    account_rows = accounts(api)
    activity_rows = activities(api, account_rows) if args.action in {"activities", "dividends", "sync"} else []
    payload: dict[str, Any] = {"ok": True, "message": "Wealthsimple bridge action completed."}
    if args.action in {"accounts", "sync"}:
        payload["accounts"] = account_rows
    if args.action in {"holdings", "sync"}:
        payload["holdings"] = holdings(api, account_rows)
    if args.action in {"activities", "sync"}:
        payload["activities"] = activity_rows
    if args.action in {"dividends", "sync"}:
        payload["dividends"] = dividends(activity_rows)
    if args.action in {"history", "sync"}:
        payload["netWorth"] = history(api, account_rows)
    emit(payload)


if __name__ == "__main__":
    main()
