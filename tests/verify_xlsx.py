"""
Independent check of the exported workbook using openpyxl (not SheetJS).

    npm test                       # writes the sample workbook
    python3 tests/verify_xlsx.py   # reads it back independently

Requires: pip install openpyxl
"""
import json
import os
import sys
import tempfile
from datetime import datetime

from openpyxl import load_workbook

out_dir = os.environ.get("TKS_XLSX_OUT", os.path.join(tempfile.gettempdir(), "tks-export-check"))
wb = load_workbook(os.path.join(out_dir, "sample.xlsx"))
expected = json.load(open(os.path.join(out_dir, "expected.json")))
ws = wb.active
failures = []


def check(cond, message):
    if not cond:
        failures.append(message)


check(ws.max_column == 4, f"expected 4 columns, found {ws.max_column}")
check(ws.max_row == len(expected) + 1, f"expected {len(expected) + 1} rows, found {ws.max_row}")
check([c.value for c in ws[1]] == ["Employee Name", "Badge ID", "Check-In", "Check-Out"], "header row mismatch")

for i, exp in enumerate(expected, start=2):
    name, badge, cin, cout = (ws.cell(i, c) for c in range(1, 5))
    check(name.value == exp["name"] and name.data_type == "s", f"row {i}: name")
    check(badge.value == exp["badgeId"] and isinstance(badge.value, str), f"row {i}: badge id {badge.value!r}")
    check(badge.number_format == "@", f"row {i}: badge id format {badge.number_format!r}")
    check(isinstance(cin.value, datetime), f"row {i}: check-in is not a date-time ({type(cin.value).__name__})")
    check("ss" in cin.number_format, f"row {i}: check-in format lacks seconds")
    if isinstance(cin.value, datetime):
        got = [cin.value.year, cin.value.month, cin.value.day, cin.value.hour, cin.value.minute, cin.value.second]
        check(got == exp["localIn"], f"row {i}: check-in {got} != {exp['localIn']}")
    if exp["checkOut"] is None:
        check(cout.value is None, f"row {i}: check-out should be empty")
    else:
        v = cout.value
        check(isinstance(v, datetime), f"row {i}: check-out is not a date-time")
        if isinstance(v, datetime):
            got = [v.year, v.month, v.day, v.hour, v.minute, v.second]
            check(got == exp["localOut"], f"row {i}: check-out {got} != {exp['localOut']}")

check(ws.auto_filter.ref == f"A1:D{len(expected) + 1}", f"autofilter {ws.auto_filter.ref!r}")
check(all(ws.column_dimensions[c].width for c in "ABCD"), "column widths missing")

if failures:
    print("FAIL")
    for f in failures:
        print(" -", f)
    sys.exit(1)
print(f"PASS: openpyxl {__import__('openpyxl').__version__} read {ws.max_row - 1} sessions; "
      f"sample row 2 = {[ws.cell(2, c).value for c in range(1, 5)]}; formats = "
      f"{[ws.cell(2, c).number_format for c in range(1, 5)]}")
