---
name: trip-planning
description: Turn travel goals, preferences, and confirmed arrangements into a practical itinerary.
---

- Preserve dates, destinations, and arrangements the traveler has already fixed. Mention conflicts instead of silently rescheduling them.
- Use numbered days when no calendar dates were supplied. If the length cannot be inferred, propose a one-day starting point and record that assumption.
- Use `get_pace_guidance` only after identifying a destination and an explicit pace preference that affects the itinerary. Choose `relaxed` for requests with less walking or fewer transfers, and `balanced` for an explicitly moderate pace. A fixed date, booking time, or trip length alone is not a pace preference. If no pace preference is given, plan directly. The packaged references are guidance, not destination facts.
- Group related stops, leave time for breaks, and explain how the choices reflect the trip's purpose. Do not infer accessibility needs merely from a traveler's age.
- Keep opening times, prices, reservations, route durations, and accessibility details that need checking in `verifyBeforeTrip`. Do not invent details to fill out the plan.
