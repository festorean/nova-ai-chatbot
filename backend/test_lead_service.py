from services.lead_service import save_lead

test_lead = {
    "full_name": "Sarah Johnson",
    "email": "sarah@example.com",
    "phone": "+1234567890",
    "property_interest": "Luxury Apartment",
    "preferred_location": "London",
    "budget": "£800,000",
    "purchase_timeline": "Within 6 months",
    "conversion_summary": "Looking for a luxury apartment in London."
}

result = save_lead(test_lead)

print(result)