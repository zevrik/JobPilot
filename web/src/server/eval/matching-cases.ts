/**
 * Matching test set: 8 made-up people, each with 5 made-up jobs labelled as a fit or not. Most people work with skills
 * outside the 42-skill list (Swift, Kotlin, Ruby, Tableau, Figma, LLMs, Salesforce), where the rule-based score is
 * blind; one (backend-python) uses listed skills, where it should do well. Each list includes a tempting wrong job
 * (shared title word or listed skill). The labels are the developer's judgement, so this is a regression check, not a
 * benchmark.
 */
export interface MatchingJob {
  id: string;
  title: string;
  description: string;
  fit: boolean;
}

export interface MatchingCase {
  id: string;
  /** Target roles, as parsed preferences store them. */
  roles: string[];
  /** Skills on the profile (the app only stores skills from the 42-skill list). */
  skills: string[];
  /** What the person wrote, where skills outside the list appear. */
  rawText: string;
  jobs: MatchingJob[];
}

export const MATCHING_CASES: MatchingCase[] = [
  {
    id: "ios-swift",
    roles: ["iOS Engineer"],
    skills: ["Git"],
    rawText: "iOS developer, 5 years of Swift and SwiftUI, shipped consumer apps to the App Store.",
    jobs: [
      { id: "ios", title: "iOS Engineer", fit: true, description: "Build our iPhone app in Swift and SwiftUI. You will own App Store releases and work with designers on new features." },
      { id: "mobile", title: "Senior Mobile Developer", fit: true, description: "Native Apple platform work: Swift, UIKit and SwiftUI, Core Data, and shipping to TestFlight every week." },
      { id: "android", title: "Android Engineer", fit: false, description: "Build our Android app in Kotlin with Jetpack Compose. Experience with Google Play releases required." },
      { id: "backend-java", title: "Backend Engineer", fit: false, description: "Java and Spring Boot services on AWS with PostgreSQL. You will design REST APIs used by our mobile apps." },
      { id: "sales", title: "Sales Engineer", fit: false, description: "Run technical demos for prospects, answer security questionnaires and support account executives." },
    ],
  },
  {
    id: "rails",
    roles: ["Backend Engineer"],
    skills: ["PostgreSQL", "Redis"],
    rawText: "Ruby on Rails backend developer. Sidekiq, RSpec, Postgres. I want to keep working with Ruby.",
    jobs: [
      { id: "rails", title: "Senior Rails Engineer", fit: true, description: "Our monolith is Ruby on Rails with Sidekiq jobs and RSpec tests. You will improve performance and mentor others." },
      { id: "ruby", title: "Software Engineer, Payments", fit: true, description: "Work in our Ruby codebase: Rails APIs, background workers and PostgreSQL. Experience with payments is a plus." },
      { id: "go", title: "Backend Engineer", fit: false, description: "Write Go microservices with gRPC, Redis and PostgreSQL. You will run them on Kubernetes." },
      { id: "analyst", title: "Data Analyst", fit: false, description: "Build dashboards in Tableau, write SQL against Snowflake and present findings to the sales team." },
      { id: "frontend", title: "Frontend Engineer", fit: false, description: "Build our web app with React and TypeScript, styled with Tailwind CSS. Accessibility matters to us." },
    ],
  },
  {
    id: "bi-analyst",
    roles: ["Data Analyst"],
    skills: ["SQL"],
    rawText: "Analyst who builds dashboards in Tableau and Looker, strong Excel, explains numbers to non-technical teams.",
    jobs: [
      { id: "bi", title: "Business Intelligence Analyst", fit: true, description: "Own our Looker dashboards and LookML models, write SQL, and help teams answer their own questions." },
      { id: "marketing", title: "Marketing Analyst", fit: true, description: "Measure campaign results with SQL, Excel and Tableau, and present weekly insights to the marketing team." },
      { id: "data-eng", title: "Data Engineer", fit: false, description: "Build pipelines with Spark, Airflow and dbt, write SQL, and keep our Snowflake warehouse reliable." },
      { id: "finance", title: "Financial Analyst", fit: false, description: "Budgeting and forecasting for the finance team, month-end close and variance analysis in Excel." },
      { id: "go", title: "Software Engineer", fit: false, description: "Backend services in Go and PostgreSQL, deployed on Kubernetes with Terraform." },
    ],
  },
  {
    id: "product-designer",
    roles: ["Product Designer"],
    skills: [],
    rawText: "Product designer: Figma, prototyping, design systems and user research for web and mobile apps.",
    jobs: [
      { id: "product", title: "Product Designer", fit: true, description: "Design end-to-end flows in Figma, run usability tests and grow our design system with engineers." },
      { id: "ux", title: "Senior UX Designer", fit: true, description: "Interaction design and prototyping for our mobile app, user interviews and clear Figma handoffs." },
      { id: "graphic", title: "Graphic Designer", fit: false, description: "Print and packaging design for retail, brand guidelines, Adobe InDesign and Illustrator." },
      { id: "frontend", title: "Frontend Engineer", fit: false, description: "Implement designs in React and TypeScript, write tests with Playwright." },
      { id: "support", title: "Customer Success Manager", fit: false, description: "Onboard new customers, run quarterly reviews and reduce churn across a book of accounts." },
    ],
  },
  {
    id: "backend-python",
    roles: ["Backend Engineer"],
    skills: ["Python", "FastAPI", "PostgreSQL", "Docker"],
    rawText: "Python backend engineer building APIs with FastAPI and PostgreSQL, deploying with Docker.",
    jobs: [
      { id: "fastapi", title: "Backend Engineer", fit: true, description: "Build APIs in Python with FastAPI and PostgreSQL, packaged with Docker. You will own services end to end." },
      { id: "platform", title: "Python Platform Engineer", fit: true, description: "Python services and internal APIs, Docker and Kubernetes, PostgreSQL. Reliability is part of the job." },
      { id: "ml", title: "Machine Learning Engineer", fit: false, description: "Train and deploy models with Python and PyTorch, and build evaluation pipelines." },
      { id: "frontend", title: "Frontend Engineer", fit: false, description: "React, TypeScript and Next.js for our customer dashboard." },
      { id: "analyst", title: "Data Analyst", fit: false, description: "SQL, Python and Pandas notebooks to answer product questions, plus weekly reports." },
    ],
  },
  {
    id: "llm-engineer",
    roles: ["Machine Learning Engineer"],
    skills: ["Python", "PyTorch"],
    rawText: "I build LLM applications: retrieval-augmented generation, prompt evaluation, fine-tuning, vector search.",
    jobs: [
      { id: "llm", title: "Machine Learning Engineer, LLMs", fit: true, description: "Build retrieval-augmented generation features, evaluate prompts and fine-tune open models." },
      { id: "applied-ai", title: "Applied AI Engineer", fit: true, description: "Ship features on large language models: embeddings, vector search, evaluation sets and guardrails." },
      { id: "marketing-ds", title: "Data Scientist, Marketing", fit: false, description: "Attribution models and A/B test analysis with SQL and Python for the growth team." },
      { id: "mlops", title: "DevOps Engineer", fit: false, description: "Run Kubernetes clusters with Terraform on AWS, and own CI/CD for every team." },
      { id: "java", title: "Backend Engineer", fit: false, description: "Java services with Kafka and PostgreSQL for our order system." },
    ],
  },
  {
    id: "android-kotlin",
    roles: ["Android Engineer"],
    skills: ["Java"],
    rawText: "Android developer: Kotlin, Jetpack Compose, coroutines. Published several apps on Google Play.",
    jobs: [
      { id: "android", title: "Android Engineer", fit: true, description: "Build our Android app with Kotlin and Jetpack Compose, own Google Play releases and crash monitoring." },
      { id: "mobile", title: "Mobile Developer", fit: true, description: "Native Android work in Kotlin with coroutines and Compose, plus occasional reviews of our iOS code." },
      { id: "ios", title: "iOS Engineer", fit: false, description: "Swift and SwiftUI for our iPhone and iPad apps." },
      { id: "kotlin-backend", title: "Backend Engineer", fit: false, description: "Kotlin and Spring services on the JVM with PostgreSQL and Kafka." },
      { id: "qa", title: "QA Engineer", fit: false, description: "Write end-to-end tests with Playwright and keep our release checklist honest." },
    ],
  },
  {
    id: "account-executive",
    roles: ["Account Executive"],
    skills: [],
    rawText: "B2B SaaS account executive, consistently over quota, full sales cycle, Salesforce.",
    jobs: [
      { id: "mid-market", title: "Account Executive, Mid-Market", fit: true, description: "Own the full sales cycle for mid-market SaaS customers, from discovery to close, and forecast in Salesforce." },
      { id: "enterprise", title: "Enterprise Sales Executive", fit: true, description: "Close new enterprise business for our software platform and grow a pipeline against an annual quota." },
      { id: "sales-eng", title: "Sales Engineer", fit: false, description: "Technical demos, proof-of-concept projects with REST APIs and AWS, and security reviews." },
      { id: "marketing", title: "Marketing Manager", fit: false, description: "Plan campaigns, manage the content calendar and report on lead generation." },
      { id: "support", title: "Customer Support Specialist", fit: false, description: "Answer customer tickets by chat and email and write help-centre articles." },
    ],
  },
];
