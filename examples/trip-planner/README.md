# Trip Planner

Turn a travel idea or an existing draft into a day-by-day itinerary. Include a destination, the length of your trip, and anything you want to keep fixed:

```json
{ "prompt": "Two days in Suzhou. Keep the museum booking on the first morning. We prefer less walking and would like to visit a garden." }
```

The planner returns an ordered itinerary, a short explanation, preparation notes, and anything you should check before leaving. It keeps bookings you provide and uses day numbers when no calendar dates are given. If the destination is missing, it asks one question instead of proposing an itinerary. Add the destination to your original request and run it again, keeping the dates, preferences and bookings you already supplied.

The planner needs a configured model. It uses packaged guidance when you ask for a particular pace, such as less walking or fewer transfers. It does not check live opening times, routes, prices, or bookings, and it does not write files.
