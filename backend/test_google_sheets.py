import os
from pathlib import Path

import gspread
from dotenv import load_dotenv

# Locate the backend folder
BASE_DIR = Path(__file__).resolve().parent

# Load environment variables
load_dotenv(BASE_DIR / ".env")

# Read configuration
sheet_id = os.getenv("GOOGLE_SHEET_ID")
credentials_path = os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE")

if not sheet_id or not credentials_path:
    raise ValueError("Google Sheets configuration is missing from .env")

# Resolve credentials file path
credentials_path = BASE_DIR / credentials_path

if not credentials_path.exists():
    raise FileNotFoundError("Google service account credentials file not found")

# Authenticate with Google
client = gspread.service_account(filename=str(credentials_path))

# Open the spreadsheet
spreadsheet = client.open_by_key(sheet_id)

# Access the first worksheet
worksheet = spreadsheet.sheet1

print("Successfully connected to Google Sheets!")
print("Spreadsheet:", spreadsheet.title)
print("Worksheet:", worksheet.title)
print("Column headings:", worksheet.row_values(1))
# Test writing a sample lead
test_lead = [
    "TEST-001",
    "2026-11-28 04:30",
    "Demo Customer",
    "demo@example.com",
    "+10000000000",
    "Luxury Villa",
    "Dubai",
    "$1,000,000",
    "Within 3 months",
    "New",
    "Test submission — not a real customer",
    "Test only"
]

worksheet.append_row(test_lead)

print("Successfully added a test lead to Google Sheets!")