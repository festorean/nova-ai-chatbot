"""
One-time setup: add the three Stage 3C header cells to the lead sheet.

    cd backend
    venv\\Scripts\\python -m scripts.migrate_sheet_headers            (dry run: reports only)
    venv\\Scripts\\python -m scripts.migrate_sheet_headers --apply    (writes the missing headers)

It reads only the header row. With --apply it writes only the missing header
cells among M1 "Property ID", N1 "Preferred Viewing Date" and O1 "Preferred
Viewing Time", after the original 12. It never renames, reorders, overwrites
or duplicates a header, and never touches a lead row. If the header row is not
the original 12 (plus any correct part of the new 3), it changes nothing and
lists the differences instead.

Run it once, then restart the backend (or wait: the backend re-checks the
header row before its next save).
"""

import sys

from services.lead_service import EXPECTED_HEADERS, migrate_headers, worksheet


def main(argv: list[str]) -> int:
    apply = "--apply" in argv
    report = migrate_headers(worksheet, apply=apply)
    state = report["state"]

    print("Expected header row (15 columns):")
    for number, name in enumerate(EXPECTED_HEADERS, start=1):
        print(f"  {number:>2}. {name}")
    print()

    if state == "ready":
        print("The header row is already correct. Nothing to do.")
        return 0
    if state == "unexpected":
        print("STOPPED: the header row is not what this script expects, so nothing was changed.")
        for problem in report["problems"]:
            print("  -", problem)
        print("Fix the header row by hand (or tell the developer), then run this again.")
        return 2

    # needs_migration
    if not apply:
        print("Dry run. These headers would be added after the original 12:")
        for name in report["missing"]:
            print("  +", name)
        print("Run again with --apply to write them.")
        return 0

    print("Added:", ", ".join(report["applied"]))
    print("Header row now:", report.get("state_after"))
    return 0 if report.get("state_after") == "ready" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
