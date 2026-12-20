export const itinerary = {
  status: "planned",
  plan: {
    title: "A relaxed day in Suzhou",
    destination: "Suzhou",
    days: [
      {
        title: "Day 1",
        activities: [
          {
            kind: "place",
            title: "A garden",
            description: "Take breaks and stay in one area.",
          },
        ],
      },
    ],
    preparation: [],
    verifyBeforeTrip: ["Check opening times."],
    assumptions: [],
  },
  summary: "Keeping the stops nearby gives you time to rest.",
};
export const needsInfo = {
  status: "needs_info",
  question: "Which city would you like to visit?",
};

export const source =
  "The team agreed that Ada will confirm the rollout on Friday.";
export const meetingReplies = [
  { valid: true, type: "action", reason: "The team assigned a follow-up." },
  {
    title: "Archive review",
    bullets: ["Confirm the rollout on Friday."],
    sections: [
      {
        heading: "Actions",
        points: ["Ada will confirm the rollout on Friday."],
      },
    ],
  },
  { passed: true, issues: [] },
];
