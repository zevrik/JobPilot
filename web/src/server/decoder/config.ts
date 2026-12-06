/**
 * Job posting decoder settings shared with the pipeline (pipeline/pipeline/decode.py). The source of truth is
 * shared/decoder.json; a unit test checks this copy against it (the web build does not read files outside web/).
 */
export const DECODER = {
  "promptVersion": "decode-v2",
  "jobsPerRequest": 5,
  "maxPostingChars": 12000,
  "postingTailChars": 4000,
  "maxQuoteChars": 300,
  "maxItemChars": 100,
  "maxMustHave": 8,
  "maxNiceToHave": 6,
  "negations": [
    "not",
    "no",
    "unable",
    "cannot",
    "can't",
    "won't",
    "isn't",
    "ineligible",
    "without"
  ],
  "minComparables": 5,
  "noEstimateFamilies": [
    "operations",
    "other"
  ],
  "signals": [
    {
      "kind": "on_call",
      "label": "On-call",
      "tone": "caution",
      "evidence": [
        "on-call",
        "on call",
        "oncall",
        "pager",
        "after-hours",
        "after hours",
        "24/7"
      ]
    },
    {
      "kind": "relocation_required",
      "label": "Relocation required",
      "tone": "caution",
      "evidence": [
        "relocat",
        "move to",
        "based in",
        "must live",
        "reside"
      ]
    },
    {
      "kind": "relocation_support",
      "label": "Relocation support",
      "tone": "plus",
      "evidence": [
        "relocat"
      ],
      "rejectNegated": true
    },
    {
      "kind": "visa_sponsorship",
      "label": "Visa sponsorship",
      "tone": "plus",
      "evidence": [
        "visa",
        "sponsor"
      ],
      "rejectNegated": true
    },
    {
      "kind": "no_visa_sponsorship",
      "label": "No visa sponsorship",
      "tone": "caution",
      "evidence": [
        "visa",
        "sponsor",
        "authoriz",
        "authoris",
        "right to work",
        "citizen",
        "green card"
      ]
    },
    {
      "kind": "security_clearance",
      "label": "Security clearance",
      "tone": "caution",
      "evidence": [
        "clearance",
        "cleared",
        "ts/sci",
        "secret"
      ]
    },
    {
      "kind": "travel",
      "label": "Travel required",
      "tone": "caution",
      "evidence": [
        "travel"
      ]
    },
    {
      "kind": "office_days",
      "label": "Set office days",
      "tone": "info",
      "evidence": [
        "office",
        "onsite",
        "on-site",
        "on site",
        "in person",
        "in-person",
        "hybrid"
      ]
    },
    {
      "kind": "fast_paced",
      "label": "Fast-paced",
      "tone": "caution",
      "evidence": [
        "fast-paced",
        "fast paced",
        "fast-moving",
        "fast moving",
        "high-pressure",
        "high pressure",
        "hustle",
        "rapid"
      ]
    },
    {
      "kind": "long_hours",
      "label": "Long or irregular hours",
      "tone": "caution",
      "evidence": [
        "overtime",
        "weekend",
        "evening",
        "night",
        "shift",
        "long hours",
        "extended hours",
        "flexib"
      ]
    },
    {
      "kind": "contract",
      "label": "Contract or fixed-term",
      "tone": "info",
      "evidence": [
        "contract",
        "fixed-term",
        "fixed term",
        "temporary",
        "temp ",
        "months",
        "freelance"
      ]
    }
  ],
  "roleFamilies": [
    "software_backend",
    "software_frontend",
    "software_fullstack",
    "software_mobile",
    "software_other",
    "data_engineering",
    "data_science_ml",
    "data_analytics",
    "devops_sre_infra",
    "security",
    "qa_test",
    "product_management",
    "design",
    "engineering_management",
    "sales",
    "customer_success_support",
    "marketing",
    "finance_accounting",
    "people_recruiting",
    "operations",
    "legal",
    "other"
  ],
  "levels": [
    "intern",
    "entry",
    "mid",
    "senior",
    "lead",
    "manager",
    "executive",
    "unknown"
  ],
  "currencies": [
    "USD",
    "CAD",
    "GBP",
    "EUR",
    "AUD",
    "NZD",
    "INR",
    "SGD",
    "CHF",
    "SEK",
    "NOK",
    "DKK",
    "PLN",
    "JPY",
    "BRL",
    "MXN",
    "ILS",
    "AED",
    "ZAR",
    "HKD"
  ]
} as const;

export type SignalKind = (typeof DECODER.signals)[number]["kind"];
export type SignalTone = (typeof DECODER.signals)[number]["tone"];
