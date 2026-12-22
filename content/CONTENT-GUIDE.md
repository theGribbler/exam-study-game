# Content guide

How to write and check questions for the exam game. The game has one exam
track per certification, listed in `content/tracks.json`: AWS GenAI
(`content/aws/`, the AWS Certified Generative AI Developer – Professional exam,
AIP-C01) and SnowPro Core (`content/snowpro/`, COF-C03). A wrong answer key is
worse than no question, so every item is checked against the official
documentation page it cites before it enters the bank.

Run the validator for the track you changed after every change:

```sh
python3 tools/validate_content.py --track aws
python3 tools/validate_content.py --track snowpro
```

It exits non-zero on any schema error. Coverage shortfalls (too few items for a
concept, too few mock-pool items for a domain) are warnings only, so content can
land one stage at a time.

## Files

Each track's folder holds these files. `content/tracks.json` lists the tracks in
home-screen order, with each one's content folder and save folder.

| File | Holds |
|---|---|
| `exam.json` | The exam's rules: name and code, its domains with names and weights, its task statements (optional), its stage titles, and the readiness-mock format (questions, minutes, pass marks, passes in a row, mock-pool target). The game and the validator read these instead of built-in values. |
| `concepts.json` | The concept map: every concept the game schedules, with its exam domain, task, stage and sources. |
| `case-study.json` | Optional. The fictional company and one narrative beat per pair of concepts, in introduction order. AWS has one; SnowPro has none, so its sessions show no story cards. |
| `items/stage-N.json` | The items for concepts in stage N (1 to 5). An item's concept must belong to the stage of its file. |

The AWS stages, in order: 1 API front door; 2 model interaction and routing;
3 RAG and data; 4 safety and privacy; 5 monitoring and cost.

## Exam reference (AWS track)

The SnowPro Core domains and weights are in `content/snowpro/exam.json`.

| Domain | Name | Weight |
|---|---|---|
| 1 | Foundation Model Integration, Data Management, and Compliance | 31% |
| 2 | Implementation and Integration | 26% |
| 3 | AI Safety, Security, and Governance | 20% |
| 4 | Operational Efficiency and Optimization for GenAI Applications | 12% |
| 5 | Testing, Validation, and Troubleshooting | 11% |

Task statements: 1.1 Analyze requirements and design GenAI solutions; 1.2 Select
and configure FMs; 1.3 Implement data validation and processing pipelines for FM
consumption; 1.4 Design and implement vector store solutions; 1.5 Design
retrieval mechanisms for FM augmentation; 1.6 Implement prompt engineering
strategies and governance for FM interactions; 2.1 Implement agentic AI
solutions and tool integrations; 2.2 Implement model deployment strategies;
2.3 Design and implement enterprise integration architectures; 2.4 Implement FM
API integrations; 2.5 Implement application integration patterns and development
tools; 3.1 Implement input and output safety controls; 3.2 Implement data
security and privacy controls; 3.3 Implement AI governance and compliance
mechanisms; 3.4 Implement responsible AI principles; 4.1 Implement cost
optimization and resource efficiency strategies; 4.2 Optimize application
performance; 4.3 Implement monitoring systems for GenAI applications;
5.1 Implement evaluation systems for GenAI; 5.2 Troubleshoot GenAI applications.

Exam question formats: multiple choice (one correct answer of four) and multiple
response (two or more correct of five or more; every correct option must be
chosen and no wrong one).

## Concept schema

```json
{
  "id": "apigw-request-validation",
  "name": "API Gateway request validation",
  "tag": "weak",
  "domain": 2,
  "exam_task": "2.4",
  "exam_skill": "2.4.1",
  "stage": 1,
  "summary": "Request validators check required parameters and validate the body ...",
  "pdf_example": "API Gateway to provide custom API clients with request validation",
  "source_urls": ["https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-request-validation.html"]
}
```

- `tag` is `weak` for a skill the maintainer missed on a practice exam
  (listed in `docs/weak-spots-aws-study-links.pdf`, not in the public copy) and `core` for a heavily tested topic outside that list.
  Weak concepts carry more items and come up more often at the start.
- `exam_task` is the official task statement (for example `2.4`), one of the
  `tasks` in the track's `exam.json`. A track whose `exam.json` lists no tasks
  leaves it out. The SnowPro tasks come from the official
  SnowPro Core (COF-C03) study guide on snowflake.com, which also lists the topics under
  each task. `exam_skill` is the exam-guide skill (for
  example `2.4.1`) and is required for weak concepts. Both must sit inside
  `domain`.
- `stage` places the concept in one of the stages `exam.json` lists. For AWS a
  stage is where the concept lives in the case-study company's system; for
  SnowPro each stage is one exam domain.
- `pdf_example` (weak only, optional) is the example wording from the PDF.
- `source_urls` lists the doc pages the concept is drawn from. Items may cite
  other pages too.
- Order matters: within a stage, concepts are listed in the order the case study
  introduces them.

A core topic that a weak concept already covers is not added again. For
example, inference parameters are covered by the weak concept
`inference-parameters`, so there is no separate core concept for them.

## Case-study schema

```json
{
  "company": {"name": "...", "premise": "...", "role": "..."},
  "stages": [
    {
      "stage": 1,
      "title": "API front door",
      "intro": "...",
      "beats": [
        {"id": "s1-b1", "concepts": ["apigw-openapi-api-first", "apigw-request-validation"], "text": "..."}
      ]
    }
  ]
}
```

Each beat introduces one or two concepts from its own stage (two is the norm; a
single concept only for the odd one out). Every concept appears in exactly one
beat. A new concept needs a new beat, or a place in a beat that has only one.
Keep beats to two or three sentences describing a request that lands on the
engineer's desk, without naming the answer.

## Item schema

### Fields every item has

| Field | Rule |
|---|---|
| `id` | Unique across all stage files. Convention: `s<stage>-<concept-id>-<round>-<nn>`, for example `s1-apigw-request-validation-gap-01`. Never reuse or renumber an ID: progress and flags refer to it. |
| `concept` | A concept ID from `concepts.json` whose stage matches the file. |
| `round_type` | `architecture_gap`, `distractor_strike`, `service_duel` or `pressure`. |
| `level` | 1 recognize the service; 2 compare similar options; 3 multi-constraint scenario. |
| `domain` | 1–5, the same as the concept's domain. |
| `stem` | The question or scenario. Use the case-study company where it reads naturally. |
| `source_url` | The https AWS doc page the answer is checked against. |
| `evidence` | A sentence quoted word for word from that page that supports the answer. |
| `verified_on` | The date (`YYYY-MM-DD`) the item was last checked against the page. |
| `extra_sources` | Optional. A list of `{"url", "evidence"}` for items that rely on a second page, such as a Service Duel spanning two services. |

### Options

Architecture Gap, Distractor Strike and Pressure items carry `options`. Every
option has `id`, `text`, `correct` (true or false) and `explanation`. Every
wrong option (distractor) also has `ref`: the name of the real service,
feature or setting it represents. Service Duel cards each carry an
`explanation` too. Feedback shows all of these, so explain why the correct
option is right and why each distractor is wrong for this scenario, not just
what the distractor is.

### Architecture Gap

A scenario plus an ordered list of architecture components with one gap. The player
picks the component that fills it. `nodes` is the flow left to right;
`gap_index` points at the missing node (its label is a placeholder such as
`"?"`). At least three options, exactly one correct.

```json
{
  "id": "s1-apigw-request-validation-gap-01",
  "concept": "apigw-request-validation",
  "round_type": "architecture_gap",
  "level": 1,
  "domain": 2,
  "stem": "Requests with a missing question field must be rejected with a 400 before any Lambda function runs ...",
  "nodes": ["Web shop and mobile app", "Amazon API Gateway REST API method", "?", "AWS Lambda integration", "Amazon Bedrock"],
  "gap_index": 2,
  "options": [
    {"id": "a", "text": "An API Gateway request validator with a JSON schema model on the method", "correct": true, "explanation": "..."},
    {"id": "b", "text": "An AWS WAF web ACL associated with the API stage", "correct": false, "ref": "AWS WAF", "explanation": "..."}
  ],
  "source_url": "https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-request-validation.html",
  "evidence": "When the validation fails, API Gateway immediately fails the request, returns a 400 error response to the caller, and publishes the validation results in CloudWatch Logs.",
  "verified_on": "2026-12-01"
}
```

### Distractor Strike

An exam-style question where the player strikes two wrong options, tagging each with a
reason, before answering. Exactly one correct option and at least two
distractors (four options is standard). Every distractor has a `reason_tag`,
which is the reason the player should pick when striking it:

| `reason_tag` | Use when the distractor ... |
|---|---|
| `wrong-service` | is a real service or setting that does a different job. |
| `misses-constraint` | could work in general but breaks a requirement stated in the stem (latency, cost, no code, Region, and so on). |
| `extra-overhead` | works, but with more code, operations or moving parts than the best answer. |
| `wrong-scope` | acts at the wrong layer or on the wrong resource (for example logs instead of live traffic). |
| `insecure` | weakens security, privacy or compliance. |

```json
{
  "id": "s1-lambda-timeout-guards-strike-01",
  "round_type": "distractor_strike",
  "options": [
    {"id": "a", "text": "Check context.get_remaining_time_in_millis() ...", "correct": true, "explanation": "..."},
    {"id": "c", "text": "Raise the function timeout to the 15-minute maximum", "correct": false,
     "ref": "Lambda function timeout", "reason_tag": "misses-constraint", "explanation": "..."}
  ]
}
```

### Service Duel

The player sorts short scenario cards between two commonly confused services or
features. `duel` names the `left` and `right` sides; each card has `text`,
`answer` (`left` or `right`) and `explanation`. At least three cards, with at
least one for each side. Cite the second service's page in `extra_sources`.

Every card also carries its own `source_url` and `evidence`: the page and the
sentence, quoted word for word, that settle that card. Give the page even when
it is the item's own `source_url`. The feedback screen links each card to its
sentence.

```json
{
  "id": "s1-wavelength-edge-deployment-duel-01",
  "round_type": "service_duel",
  "stem": "Sort each requirement to the service that meets it.",
  "duel": {"left": "AWS Wavelength", "right": "AWS Global Accelerator"},
  "cards": [
    {"text": "Run pre-processing inside a carrier's 5G network ...", "answer": "left", "explanation": "...",
     "source_url": "https://docs.aws.amazon.com/wavelength/latest/developerguide/architecture.html", "evidence": "..."},
    {"text": "Give partner systems two fixed IP addresses ...", "answer": "right", "explanation": "...",
     "source_url": "https://docs.aws.amazon.com/global-accelerator/latest/dg/what-is-global-accelerator.html", "evidence": "..."}
  ],
  "extra_sources": [{"url": "https://docs.aws.amazon.com/global-accelerator/latest/dg/what-is-global-accelerator.html", "evidence": "..."}]
}
```

### Pressure Round

A timed, exam-format question. The player also rates confidence (Guess, Unsure, Sure).

- `response` is `single` (exactly four options, one correct) or `multiple`
  (at least five options, at least two correct, at least one wrong). For
  multiple response, say how many to pick in the stem ("Select TWO.").
- In a `multiple` item, every option also carries its own `source_url` and
  `evidence`, as Service Duel cards do. For a wrong option, quote what that
  feature actually does.
- `pool` is `session` or `mock`. Session items are served in 5-minute sessions,
  repairs and the 10-question timed set. Mock items are reserved for readiness
  mocks and are never served anywhere else, so the player meets them fresh. Never move
  an item between pools once the player may have seen it.

```json
{
  "id": "s1-apigw-response-streaming-pressure-01",
  "round_type": "pressure",
  "pool": "session",
  "response": "single",
  "options": [
    {"id": "a", "text": "Set the integration's response transfer mode to STREAM ...", "correct": true, "explanation": "..."},
    {"id": "b", "text": "Enable API Gateway caching on the stage", "correct": false, "ref": "API Gateway stage caching", "explanation": "..."}
  ]
}
```

`items/stage-1.json` has one complete, verified item of each round type to copy.

## Verification procedure

Do this for every new item and every edited item:

1. Fetch the page in `source_url` (and any `extra_sources`) and read the part
   that covers the item.
2. Confirm the correct option is right on that page, and that each distractor
   is wrong for the scenario as written. If the page is silent on a distractor,
   either find a page that settles it or rewrite the distractor.
3. Copy one supporting sentence from the page, word for word, into `evidence`.
   Prefer the sentence that most directly proves the answer.
   Service Duel cards and the options of `multiple` Pressure items each get
   their own sentence the same way.
4. Set `verified_on` to today's date.
5. Run the validator, then `python3 tools/verify_evidence.py --track <track> --item <id>`, which
   downloads each cited page and checks every quote in the item word for word.
   It needs network access.

If the page cannot be fetched, or it contradicts what you expected, do not add
the item. If the docs contradict how the game frames a topic, raise it with the maintainer
before writing around it.

Flagged items: the player can flag an item from its feedback screen, and
`tools/list_flags.py` lists open flags. Fix the item by re-running this
procedure. The new `verified_on` date is what clears the flag.

## Distractor rules

- Every distractor is a real service, feature or setting of the exam's platform
  that a question in that domain would plausibly offer. No made-up services, no
  joke options, no options from an unrelated field. Name it in `ref`.
- Good distractors come from the confusable pairs below, from neighboring
  settings of the same service (another API Gateway feature, another Step
  Functions state, another inference parameter), or from options that would
  work but break a stated constraint.
- Avoid "all of the above" and "none of the above", and avoid making the correct
  option the longest or most detailed one.
- Keep claims in explanations to what the cited pages support.

## Commonly confused pairs from the weak spots

Use these for Service Duels and as distractors for each other.

| Pair | Telling difference |
|---|---|
| Amazon Macie vs Amazon Comprehend | Macie discovers sensitive data at rest in S3; Comprehend detects PII in text an application passes it. |
| Step Functions Parallel vs Map state | Parallel runs fixed, different branches; Map runs the same steps for each item in a collection. |
| Step Functions Choice state vs static routing in code | Choice routes each request at run time on its content; static routing maps task types to models in configuration. |
| Step Functions Standard vs Express workflows | Standard for long-running, exactly-once workflows; Express for high-volume, short event processing. |
| AWS Wavelength vs AWS Global Accelerator | Wavelength runs compute inside carrier 5G networks; Global Accelerator routes internet traffic over the AWS network to Regional endpoints with static IPs. |
| On-demand vs Provisioned Throughput | Pay per token with shared capacity, or buy model units for guaranteed throughput (and to serve many custom models). |
| On-demand vs batch inference | Real-time calls, or an S3-driven batch job at a lower price for work that can wait. |
| Cross-Region inference profile vs application inference profile | Cross-Region profiles spread load across Regions; application profiles tag usage for cost tracking. |
| InvokeModel vs Converse | Model-specific request body, or one message format across models with tool use. |
| Retrieve vs RetrieveAndGenerate | Return matching chunks for your own prompt, or generate the answer with citations. |
| Temperature vs top-p vs top-k | Randomness of sampling; cumulative-probability cutoff; fixed number of candidate tokens. |
| maxTokens vs stop sequences | Hard cap on generated tokens, or stop at specific text. |
| API Gateway request validator vs Lambda authorizer vs AWS WAF | Payload and parameter checks; caller authorization; web-traffic filtering. |
| API Gateway BUFFERED vs STREAM transfer mode | Wait for the full integration response, or send it as it is produced. |
| API Gateway mapping templates vs AWS WAF rule actions | Reshape the request or response; allow, block, count or challenge traffic. |
| Bedrock Guardrails sensitive information filters vs CloudWatch Logs data protection | Mask PII in model input and output; mask PII in log events. |
| Guardrail attached to a model call vs ApplyGuardrail API | Checks the Bedrock call it is attached to; checks any text without invoking a model. |
| Rekognition DetectModerationLabels vs Comprehend toxicity detection | Unsafe images and video; toxic text. |
| S3 Lifecycle expiration vs S3 Object Lock | Delete data after a retention period; prevent deletion before one. |
| S3 Versioning vs S3 Replication | Keep prior versions in a bucket; copy objects to another bucket, Region or account. |
| CloudTrail data events vs management events | Object-level access such as S3 GetObject; control-plane operations. |
| CloudWatch RUM vs CloudWatch Synthetics | Real users' browser sessions; scripted canary journeys. |
| SageMaker deployment guardrails vs Lambda weighted aliases | Blue/green traffic shifting with alarm rollback for endpoints; weighted traffic split between Lambda versions. |
| Prompt Management versions vs Flows aliases | Immutable prompt snapshots; a pointer that routes callers to a flow version. |
| Fine-tuning vs continued pre-training vs distillation | Labeled examples; unlabeled domain text; teacher model training a smaller student. |
| Transcribe custom vocabulary vs custom language model | Specific terms and spellings; domain-wide speech patterns trained on text. |
| Fixed-size vs hierarchical vs semantic chunking | Even token chunks; parent and child chunks; splits at meaning boundaries. |
| DynamoDB BatchGetItem vs Scan | Fetch known keys efficiently; read the whole table. |
| Well-Architected custom lens vs review template vs profile | Your own best-practice questions; pre-filled answers reused across workloads; business priorities that rank questions. |

## Count targets

Counts are session-pool items per concept (mock-pool items are counted
separately below).

- Weak concepts: at least 8 items. Core concepts: at least 5.
- Spread each concept's items across round types (at least one of each where the
  concept suits it) and across levels 1, 2 and 3. The engine picks items at the
  concept's current level and falls back to the nearest level, so a concept with
  only level 1 items cannot train level 3.
- Repairs serve a different item or round type on the same concept, so every
  concept needs at least two items before it can repair well.

### Mock pool

Readiness mocks draw only from Pressure items with `"pool": "mock"`. The pool
needs at least 80 items, split by the exam's domain weights:

| Domain | Mock-pool items |
|---|---|
| 1 | 25 |
| 2 | 21 |
| 3 | 16 |
| 4 | 10 |
| 5 | 9 |

Include multiple-response items in the mix, as on the real exam. The validator
reports session-pool and mock-pool Pressure counts per domain and warns while
any domain is short.
