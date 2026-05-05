#!/usr/bin/env python3
"""Local Wealthsimple bridge for Dividend Dashboard.

Commands:
  login --username EMAIL --password PASSWORD [--otp CODE] --session-file PATH
  sync --session-file PATH [--username EMAIL]

The script prints one JSON object to stdout and keeps tokens in session-file.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from typing import Any


def _json_default(value: Any) -> Any:
    if hasattr(value, "to_dict"):
        return value.to_dict()
    if hasattr(value, "__dict__"):
        return value.__dict__
    return str(value)


def _print(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, default=_json_default))


def _session_to_text(session: Any) -> str:
    if isinstance(session, str):
        return session
    if hasattr(session, "to_json"):
        return session.to_json()
    return json.dumps(session, default=_json_default)


def _load_api(session_file: str, username: str | None = None):
    try:
        from ws_api import WealthsimpleAPI, WSAPISession
    except ImportError:
        _print({
            "ok": False,
            "code": "missing_dependency",
            "error": "Python package ws-api is not installed. Run: pip install ws-api",
        })
        sys.exit(0)

    if not os.path.exists(session_file):
        _print({
            "ok": False,
            "code": "not_authenticated",
            "error": "No Wealthsimple session file exists. Log in first.",
        })
        sys.exit(0)

    with open(session_file, "r", encoding="utf-8") as handle:
        session_text = handle.read()

    session = WSAPISession.from_json(session_text)

    def persist_session_fct(sess: Any, _uname: str | None = None) -> None:
        os.makedirs(os.path.dirname(session_file), exist_ok=True)
        with open(session_file, "w", encoding="utf-8") as handle:
            handle.write(_session_to_text(sess))

    api = WealthsimpleAPI.from_token(session, persist_session_fct, username)
    return api


def cmd_login(args: argparse.Namespace) -> None:
    try:
        from ws_api import WealthsimpleAPI, OTPRequiredException, LoginFailedException
    except ImportError:
        _print({
            "ok": False,
            "code": "missing_dependency",
            "error": "Python package ws-api is not installed. Run: pip install ws-api",
        })
        return

    def persist_session_fct(sess: Any, _uname: str | None = None) -> None:
        os.makedirs(os.path.dirname(args.session_file), exist_ok=True)
        with open(args.session_file, "w", encoding="utf-8") as handle:
            handle.write(_session_to_text(sess))

    try:
        session = WealthsimpleAPI.login(
            args.username,
            args.password,
            args.otp,
            persist_session_fct=persist_session_fct,
        )
        if session is not None:
            persist_session_fct(session, args.username)
        _print({"ok": True, "message": "Login successful."})
    except OTPRequiredException:
        _print({"ok": False, "code": "otp_required", "error": "TOTP code required."})
    except LoginFailedException as exc:
        _print({"ok": False, "code": "login_failed", "error": str(exc) or "Login failed."})
    except Exception as exc:
        _print({"ok": False, "code": "login_error", "error": str(exc)})


def _security_cache_getter(ws_security_id: str) -> Any:
    cache_file_path = os.path.join(tempfile.gettempdir(), f"ws-api-{ws_security_id}.json")
    if os.path.exists(cache_file_path):
        with open(cache_file_path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    return None


def _security_cache_setter(ws_security_id: str, market_data: Any) -> Any:
    cache_file_path = os.path.join(tempfile.gettempdir(), f"ws-api-{ws_security_id}.json")
    with open(cache_file_path, "w", encoding="utf-8") as handle:
        json.dump(market_data, handle, default=_json_default)
    return market_data


def _amount(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.replace(",", ""))
        except ValueError:
            return None
    if isinstance(value, dict):
        if "amount" in value:
            return _amount(value["amount"])
        if "cents" in value:
            return float(value["cents"]) / 100
    return None


def _symbol_from_security(api: Any, security_id: str) -> str | None:
    try:
        market_data = api.get_security_market_data(security_id)
        stock = market_data.get("stock", {}) if isinstance(market_data, dict) else {}
        return stock.get("symbol")
    except Exception:
        return None


def cmd_sync(args: argparse.Namespace) -> None:
    try:
        api = _load_api(args.session_file, args.username)
        if hasattr(api, "set_security_market_data_cache"):
            api.set_security_market_data_cache(_security_cache_getter, _security_cache_setter)

        accounts = api.get_accounts()
        activities: list[dict[str, Any]] = []
        net_worth: list[dict[str, Any]] = []
        holdings: list[dict[str, Any]] = []

        try:
            identity_positions = api.get_identity_positions()
            for pos in identity_positions or []:
                security = pos.get("security", {}) if isinstance(pos, dict) else {}
                security_id = security.get("id")
                symbol = _symbol_from_security(api, security_id) if security_id else None
                holdings.append({
                    **pos,
                    "ticker": symbol or security_id,
                    "shares": _amount(pos.get("quantity") or pos.get("stockQuantity") or pos.get("balance")),
                    "costBasis": pos.get("bookValue") or pos.get("averagePrice"),
                    "marketValue": pos.get("totalValue") or pos.get("marketBookValue"),
                })
        except Exception:
            pass

        try:
            net_worth.extend(api.get_identity_historical_financials([a["id"] for a in accounts]))
        except Exception:
            pass

        for account in accounts:
            account_id = account.get("id")
            if not account_id:
                continue
            try:
                balances = api.get_account_balances(account_id)
                for security_id, quantity in (balances or {}).items():
                    if security_id in ["sec-c-cad", "sec-c-usd"]:
                        continue
                    symbol = _symbol_from_security(api, security_id)
                    holdings.append({
                        "accountId": account_id,
                        "accountName": account.get("description"),
                        "ticker": symbol or security_id,
                        "shares": _amount(quantity) or 0,
                        "currency": account.get("currency") or "CAD",
                    })
            except Exception:
                pass

            try:
                for activity in api.get_activities(account_id) or []:
                    activity["accountId"] = account_id
                    activities.append(activity)
            except Exception:
                pass

            try:
                net_worth.extend(api.get_account_historical_financials(account_id, account.get("currency") or "CAD"))
            except Exception:
                pass

        dividends = [
            item for item in activities
            if "DIV" in str(item.get("type", "")).upper() or "dividend" in str(item.get("description", "")).lower()
        ]

        _print({
            "ok": True,
            "accounts": accounts,
            "holdings": holdings,
            "activities": activities,
            "dividends": dividends,
            "netWorth": net_worth,
            "message": "Wealthsimple sync completed.",
        })
    except Exception as exc:
        _print({"ok": False, "code": "sync_error", "error": str(exc)})


def main() -> None:
    parser = argparse.ArgumentParser()
    subparsers = parser.add_subparsers(dest="command", required=True)

    login = subparsers.add_parser("login")
    login.add_argument("--username", required=True)
    login.add_argument("--password", required=True)
    login.add_argument("--otp")
    login.add_argument("--session-file", required=True)

    sync = subparsers.add_parser("sync")
    sync.add_argument("--session-file", required=True)
    sync.add_argument("--username")

    args = parser.parse_args()
    if args.command == "login":
      cmd_login(args)
    elif args.command == "sync":
      cmd_sync(args)


if __name__ == "__main__":
    main()
