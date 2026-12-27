export const CONFIG = {
  schemaVersion: 1,
  storageKey: "intimacy_tracker_entries_v1",
  metaKey: "intimacy_tracker_meta_v1",
  maxEnergySelections: 2,

  sessionTypes: [
    { id: "partnered", label: "Together" },
    { id: "solo_self", label: "On my own" },
    { id: "solo_partner", label: "Just her" },
    {id: "mutual_solo", label: "Together but solo"}
  ],

  hiddenFieldsByType: {
    partnered: [],
    solo_self: ["enjoyment_partner", "orgasms_partner", "protection"],
    solo_partner: ["enjoyment_self", "orgasms_self", "protection"],
    mutual_solo: []
  },

  timeBuckets: ["Early Morning", "Morning", "Afternoon", "Evening", "Late Night", "During the Night"],
  initiatorOptions: ["Mutual", "Self", "Partner"],
  protectionOptions: ["Condom", "None"],
  locationOptions: ["Bed", "Sofa", "Travelling", "Shower", "Other"],

  positionsByType: {
    partnered: ["Missionary", "Doggy", "Cowgirl", "69", "Sideways", "Edge of Bed", "OM", "Reverse Cowgirl", "Spooning", "Legs Up High", "Carezza", "Legs Wide", "Anal"],
    solo_self: ["Lying", "Shower", "OM", "Edging"],
    solo_partner: ["Lying", "Shower", "OM", "Edging", "Doggy"]
  },

  foreplayOptions: ["Kissing", "Oral", "Vaginal", "Handjob", "Grinding", "Massage", "Edging", "Finger", "Nipples", "Masturbation", "Games", "On face"],
  propsOptions: ["None", "Vibrator", "Lube", "Blindfold", " Restraints/ties", "Mirror", "Dildo", "Camera"],

  energyOptions: [
    "Connected",
    "Passionate",
    "Erotic",
    "Playful",
    "Intense",
    "Long",
    "Tired",
    "Sleepy",
    "BDSM",
    "Quick",
    "Slow"
  ],

  chartPeriods: [
  { id: "7d", label: "7 days", type: "days", value: 7 },
  { id: "28d", label: "28 days", type: "days", value: 28 },
  { id: "3m", label: "3 months", type: "months", value: 3 },
  { id: "6m", label: "6 months", type: "months", value: 6 },
  { id: "year", label: "This year", type: "calendar_year" },
  { id: "all", label: "All time", type: "all" }
]
};
