# Trip Planner

Turn a travel idea or an existing draft into a day-by-day itinerary. Include your destination, the length of your trip and any fixed arrangements.

```json
{ "prompt": "Two days in Suzhou. Keep the museum booking on the first morning. We prefer less walking and would like to visit a garden." }
```

The planner returns an ordered itinerary, a short explanation, preparation notes and things to check before leaving. It uses day numbers when you omit dates. If you leave the trip length open, expect a one-day starting point.

If you omit the destination, the run ends with a question. Add the destination to your original request and start a new run with the same dates, preferences and bookings.

The planner needs a configured model. It uses packaged guidance for preferences such as less walking or fewer transfers. Check the suggested schedule against your bookings before you travel. The planner cannot verify live opening times, routes, prices or reservations. It writes no files.
