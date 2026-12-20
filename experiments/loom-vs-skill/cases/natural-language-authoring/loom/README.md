# Vendor cost recommendation

Supply vendors with an ID, monthly price per seat, setup cost and security flag, together with a seat count, first-year budget and whether security is required. Prices must use the same currency unit.

The capability compares first-year costs, recommends the lowest-cost eligible vendor, or explicitly rejects recommendation when none qualifies. It delivers `report.json` and `report.md`, with every vendor's calculated cost, source ID and risks.

This experimental edition uses only supplied synthetic data, excludes taxes and does not verify vendors externally. Its output is a decision demonstration, not a real procurement recommendation.
