"""
Create the private token shared by the website's server and this backend.

Run once, from the backend folder:  python scripts/create_api_token.py

Adds NOVA_API_TOKEN to backend/.env and frontend/frontend/.env.local (both
kept out of git). Existing lines are never changed, and the token is never
printed. Restart both servers afterwards.
"""

import re
import secrets
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
BACKEND_ENV = BACKEND / ".env"
FRONTEND_ENV = BACKEND.parent / "frontend" / "frontend" / ".env.local"
LINE = re.compile(r"^NOVA_API_TOKEN[ \t]*=[ \t]*[\"']?([^\"'\r\n]*)", re.MULTILINE)


def read_token(path: Path) -> str | None:
    """The file's token; "" for an empty entry; None when there is no entry."""
    if not path.exists():
        return None
    found = LINE.search(path.read_text(encoding="utf-8"))
    return found.group(1).strip() if found else None


def append_token(path: Path, token: str) -> None:
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    gap = "" if not text or text.endswith("\n") else "\n"
    with path.open("a", encoding="utf-8") as file:
        file.write(f"{gap}NOVA_API_TOKEN={token}\n")


def set_up(backend_env: Path, frontend_env: Path) -> str:
    mine, theirs = read_token(backend_env), read_token(frontend_env)
    if mine == "" or theirs == "":
        return "A NOVA_API_TOKEN line is empty. Remove that line and run this again."
    if mine and theirs:
        return ("Already set up: both files hold the same token." if mine == theirs
                else "The two files hold different tokens. Remove one line and run this again.")
    token = mine or theirs or secrets.token_urlsafe(32)
    if not mine:
        append_token(backend_env, token)
    if not theirs:
        append_token(frontend_env, token)
    return "Token saved in backend/.env and frontend/frontend/.env.local. Restart both servers."


if __name__ == "__main__":
    print(set_up(BACKEND_ENV, FRONTEND_ENV))
