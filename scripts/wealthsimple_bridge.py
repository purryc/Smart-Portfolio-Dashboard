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
import subprocess
import sys
import tempfile
import uuid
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
        _install_powershell_transport()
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


def _install_powershell_transport() -> None:
    if os.name != "nt":
        return

    try:
        from ws_api.wealthsimple_api import WealthsimpleAPIBase
    except Exception:
        return

    if getattr(WealthsimpleAPIBase, "_dividend_dashboard_ps_transport", False):
        return

    def send_http_request(self: Any, url: str, method: str = "POST", data: dict | None = None, headers: dict | None = None, return_headers: bool = False) -> Any:
        request_headers = dict(headers or {})
        if method == "POST":
            request_headers["Content-Type"] = "application/json"

        if getattr(self.session, "session_id", None):
            request_headers["x-ws-session-id"] = self.session.session_id
        if getattr(self.session, "access_token", None) and (not data or data.get("grant_type") != "refresh_token"):
            request_headers["Authorization"] = f"Bearer {self.session.access_token}"
        if getattr(self.session, "wssdi", None):
            request_headers["x-ws-device-id"] = self.session.wssdi
        request_headers.setdefault("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")

        script = r"""
$ErrorActionPreference = 'Stop'
$headersObject = $env:WS_HEADERS_JSON | ConvertFrom-Json
$headers = @{}
$headersObject.PSObject.Properties | ForEach-Object { $headers[$_.Name] = [string]$_.Value }
$params = @{
  Uri = $env:WS_URL
  Method = $env:WS_METHOD
  Headers = $headers
  UseBasicParsing = $true
}
if ($env:WS_BODY_JSON) {
  $params['Body'] = $env:WS_BODY_JSON
}
try {
  $response = Invoke-WebRequest @params
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  if ($env:WS_RETURN_HEADERS -eq '1') {
    $headerLines = @()
    $response.Headers.GetEnumerator() | ForEach-Object { $headerLines += "$($_.Key): $($_.Value)" }
    ($headerLines -join "`r`n") + "`r`n`r`n" + $response.Content
  } else {
    $response.Content
  }
} catch {
  $status = $null
  $content = ''
  if ($_.Exception.Response) {
    $status = [int]$_.Exception.Response.StatusCode
    try {
      $reader = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())
      $content = $reader.ReadToEnd()
    } catch {}
  }
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  @{ error = 'http_error'; status = $status; body = $content; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
"""
        env = os.environ.copy()
        env.update({
            "WS_URL": url,
            "WS_METHOD": method,
            "WS_HEADERS_JSON": json.dumps(request_headers),
            "WS_BODY_JSON": json.dumps(data) if data is not None else "",
            "WS_RETURN_HEADERS": "1" if return_headers else "0",
        })
        completed = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
            env=env,
        )
        text = completed.stdout.strip()
        if return_headers:
            return text
        try:
            payload = json.loads(text)
        except Exception as exc:
            raise Exception(f"HTTP request failed: non-JSON response from {url}: {text[:500]}") from exc
        if isinstance(payload, dict) and payload.get("error") == "http_error":
            raise Exception(str(payload.get("body") or payload.get("message") or payload)[:1000])
        return payload

    WealthsimpleAPIBase.send_http_request = send_http_request
    WealthsimpleAPIBase._dividend_dashboard_ps_transport = True


def _windows_login_bootstrap() -> dict[str, str] | None:
    if os.name != "nt":
        return None

    script = r"""
$ErrorActionPreference = 'Stop'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$headers = @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' }
$login = Invoke-WebRequest -UseBasicParsing 'https://my.wealthsimple.com/app/login' -Headers $headers -WebSession $session
$app = [regex]::Match($login.Content, 'src="(https://assets\.wealthsimple\.com/app-[a-f0-9]+\.js)"').Groups[1].Value
$wssdi = ($session.Cookies.GetCookies('https://my.wealthsimple.com') | Where-Object Name -eq 'wssdi' | Select-Object -First 1).Value
if (-not $app -or -not $wssdi) { throw 'Unable to bootstrap Wealthsimple login page.' }
$js = Invoke-WebRequest -UseBasicParsing $app -Headers $headers
$clientId = [regex]::Match($js.Content, 'env:"production",clientId:"([a-f0-9]+)",scope:"read write"').Groups[1].Value
if (-not $clientId) {
  $clientId = [regex]::Matches($js.Content, 'clientId:"([a-f0-9]+)"')[1].Groups[1].Value
}
if (-not $clientId) { throw 'Unable to find Wealthsimple clientId.' }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
@{ wssdi = $wssdi; clientId = $clientId } | ConvertTo-Json -Compress
"""

    try:
        completed = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=45,
        )
        return json.loads(completed.stdout)
    except Exception:
        return None


def _login_with_bootstrap(
    WealthsimpleAPI: Any,
    WSAPISession: Any,
    username: str,
    password: str,
    otp: str | None,
    persist_session_fct: Any,
) -> Any:
    bootstrap = _windows_login_bootstrap()
    if not bootstrap:
        return WealthsimpleAPI.login(
            username,
            password,
            otp,
            persist_session_fct=persist_session_fct,
        )

    session_id = str(uuid.uuid4())
    powershell_session = _windows_password_grant(
        username,
        password,
        otp,
        bootstrap["clientId"],
        bootstrap["wssdi"],
        session_id,
    )
    if powershell_session:
        session = WSAPISession()
        session.client_id = bootstrap["clientId"]
        session.wssdi = bootstrap["wssdi"]
        session.session_id = session_id
        session.access_token = powershell_session["access_token"]
        session.refresh_token = powershell_session["refresh_token"]
        persist_session_fct(session, username)
        return session

    api = WealthsimpleAPI.__new__(WealthsimpleAPI)
    api.security_market_data_cache_getter = None
    api.security_market_data_cache_setter = None
    api.account_cache = {}
    api.session = WSAPISession()
    api.session.wssdi = bootstrap["wssdi"]
    api.session.client_id = bootstrap["clientId"]
    api.session.session_id = session_id
    return api.login_internal(
        username,
        password,
        otp,
        persist_session_fct=persist_session_fct,
    )


def _windows_password_grant(
    username: str,
    password: str,
    otp: str | None,
    client_id: str,
    wssdi: str,
    session_id: str,
) -> dict[str, Any] | None:
    if os.name != "nt":
        return None

    script = r"""
$ErrorActionPreference = 'Stop'
$headers = @{
  'Content-Type' = 'application/json'
  'x-wealthsimple-client' = '@wealthsimple/wealthsimple'
  'x-ws-profile' = 'undefined'
  'x-ws-device-id' = $env:WS_WSSDI
  'x-ws-session-id' = $env:WS_SESSION_ID
  'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
}
if ($env:WS_OTP) {
  $headers['x-wealthsimple-otp'] = "$($env:WS_OTP);remember=true"
}
$body = @{
  grant_type = 'password'
  username = $env:WS_USERNAME
  password = $env:WS_PASSWORD
  skip_provision = 'true'
  scope = 'invest.read trade.read tax.read'
  client_id = $env:WS_CLIENT_ID
  otp_claim = $null
} | ConvertTo-Json -Compress
try {
  $response = Invoke-WebRequest -UseBasicParsing -Method Post 'https://api.production.wealthsimple.com/v1/oauth/v2/token' -Headers $headers -Body $body
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $response.Content
} catch {
  $status = $null
  $content = ''
  if ($_.Exception.Response) {
    $status = [int]$_.Exception.Response.StatusCode
    try {
      $reader = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())
      $content = $reader.ReadToEnd()
    } catch {}
  }
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  @{ error = 'http_error'; status = $status; body = $content; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
"""

    env = os.environ.copy()
    env.update({
        "WS_USERNAME": username,
        "WS_PASSWORD": password,
        "WS_OTP": otp or "",
        "WS_CLIENT_ID": client_id,
        "WS_WSSDI": wssdi,
        "WS_SESSION_ID": session_id,
    })

    try:
        completed = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=45,
            env=env,
        )
        payload = json.loads(completed.stdout)
    except Exception as exc:
        raise Exception(f"PowerShell Wealthsimple login failed: {exc}")

    if "access_token" in payload and "refresh_token" in payload:
        return payload

    message = str(payload.get("body") or payload.get("message") or payload)
    lowered = message.lower()
    if "otp" in lowered or "mfa" in lowered or "two" in lowered or "2fa" in lowered:
        raise Exception("otp_required")
    raise Exception(message[:500])


def cmd_login(args: argparse.Namespace) -> None:
    try:
        from ws_api import WealthsimpleAPI, WSAPISession, OTPRequiredException, LoginFailedException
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
        session = _login_with_bootstrap(
            WealthsimpleAPI,
            WSAPISession,
            args.username,
            args.password,
            args.otp,
            persist_session_fct,
        )
        if session is not None:
            persist_session_fct(session, args.username)
        _print({"ok": True, "message": "Login successful."})
    except OTPRequiredException:
        _print({"ok": False, "code": "otp_required", "error": "TOTP code required."})
    except LoginFailedException as exc:
        _print({"ok": False, "code": "login_failed", "error": str(exc) or "Login failed."})
    except Exception as exc:
        if str(exc) == "otp_required":
            _print({"ok": False, "code": "otp_required", "error": "TOTP code required."})
            return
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


def _security_symbol_from_cache(cache: dict[str, Any], security_id: str) -> str | None:
    item = cache.get(security_id)
    if not isinstance(item, dict):
        return None
    stock = item.get("stock") if isinstance(item.get("stock"), dict) else {}
    fund = item.get("fund") if isinstance(item.get("fund"), dict) else {}
    crypto = item.get("crypto") if isinstance(item.get("crypto"), dict) else {}
    for source in (stock, fund, crypto, item):
        for key in ("symbol", "ticker", "stockSymbol"):
            value = source.get(key) if isinstance(source, dict) else None
            if value:
                return str(value)
    return None


def _security_cache_path(session_file: str) -> str:
    return os.path.join(os.path.dirname(session_file), "wealthsimple-security-cache.json")


def _load_security_cache(session_file: str) -> dict[str, Any]:
    cache_path = _security_cache_path(session_file)
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except Exception:
        return {}


def _save_security_cache(session_file: str, cache: dict[str, Any]) -> None:
    cache_path = _security_cache_path(session_file)
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    with open(cache_path, "w", encoding="utf-8") as handle:
        json.dump(cache, handle, default=_json_default)


def _resolve_security_symbol(api: Any, session_file: str, cache: dict[str, Any], security_id: str) -> str:
    symbol = _security_symbol_from_cache(cache, security_id)
    if symbol:
        return symbol
    try:
        market_data = api.get_security_market_data(security_id)
        cache[security_id] = market_data
        symbol = _security_symbol_from_cache(cache, security_id)
        if symbol:
            _save_security_cache(session_file, cache)
            return symbol
    except Exception:
        pass
    return security_id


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
        accounts = api.get_accounts()
        net_worth: list[dict[str, Any]] = []
        holdings: list[dict[str, Any]] = []
        security_cache = _load_security_cache(args.session_file)

        for account in accounts:
            account_id = account.get("id")
            if not account_id:
                continue
            account_name = account.get("description") or account.get("nickname") or account.get("type") or account_id
            currency = account.get("currency") or "CAD"

            current = ((account.get("financials") or {}).get("currentCombined") or {})
            if current:
                net_worth.append({
                    "accountId": account_id,
                    "date": "current",
                    "netLiquidationValue": current.get("netLiquidationValue"),
                    "netDeposits": current.get("netDeposits"),
                    "currency": currency,
                })

            try:
                balances = api.get_account_balances(account_id)
                for security_id, quantity in (balances or {}).items():
                    if security_id in ["sec-c-cad", "sec-c-usd"]:
                        continue
                    normalized_security_id = str(security_id).strip("[]")
                    if not normalized_security_id:
                        continue
                    ticker = _resolve_security_symbol(api, args.session_file, security_cache, normalized_security_id)
                    holdings.append({
                        "holdingKey": f"{account_id}:{normalized_security_id}",
                        "accountId": account_id,
                        "accountName": account_name,
                        "securityId": normalized_security_id,
                        "ticker": ticker,
                        "shares": _amount(quantity) or 0,
                        "currency": currency,
                    })
            except Exception:
                pass
        _save_security_cache(args.session_file, security_cache)

        _print({
            "ok": True,
            "accounts": accounts,
            "holdings": holdings,
            "activities": [],
            "dividends": [],
            "netWorth": net_worth,
            "message": "Wealthsimple accounts and holdings synced.",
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
