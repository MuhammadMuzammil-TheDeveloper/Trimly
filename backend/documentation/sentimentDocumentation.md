# Review sentiment analysis and owner alert (Milestone 7, P4-42)

SRS: FR-AI-5 and BR-7. Contract: rc3, section P4-42 and decision D2.

## 1. What it does

1. Every review gets a sentiment: `POSITIVE`, `NEUTRAL` or `NEGATIVE`, plus a confidence. The label comes from an LLM on DeepInfra (the AI part), or from the stars when the review has no comment.
2. The backend watches the labels of every salon. When the review trend turns bad, the salon owner gets an alert (in-app, push and email).

The AI only reads one review at a time. The alert rules are plain code on purpose: the SRS needs exact counts, and a model must not decide whether 3 is 2.

## 2. Classifying a review

- `POST /api/reviews` and `PATCH /api/reviews/:reviewId` are unchanged. The review is saved first (`aiSentiment = PENDING`); the sentiment is worked out in the background and never slows the request.
- **Comment present:** the model gets the stars and the redacted comment. The comment decides; the stars help.
  - Comment neutral and stars 1-2: `NEGATIVE`. Neutral and stars 4-5: `POSITIVE` (`aiSource = AI_RATING`).
  - Comment and stars clearly opposite (positive comment with 1 star, negative comment with 5 stars): the comment label stays, the confidence is halved.
- **No comment (stars only):** no AI call. 1-2 stars `NEGATIVE`, 3 `NEUTRAL`, 4-5 `POSITIVE` (`aiSource = RATING`, `aiConfidence = null`).
- **Redaction:** emails, links, phone numbers and appointment codes are replaced before the text leaves the server (`[email]`, `[link]`, `[number]`, `[code]`), and the text is cut to 1000 characters. The API key travels only in the request header. The review text is treated as data: the prompt tells the model never to follow instructions inside it, and the answer is accepted only if it is one of the three labels.
- **Confidence** is how sure the model is of its label, not how positive the text is. Models are often too sure, so it is recorded only; no rule uses it.
- **Model:** `Qwen/Qwen2.5-72B-Instruct` by default (a 70B-class model understands Roman Urdu and mixed text much better than 7-8B models; the cost per review is a fraction of a cent). Change it with `DEEPINFRA_MODEL`.
- **Timeouts and retries:** 10 seconds per call, two retries inside one call for transient errors (network, timeout, 429, 5xx). A permanent error (for example 401) or an unreadable answer is not retried inside the call. A review that failed is tried again by the cron job after 1, 5, 15 and 60 minutes; after 5 attempts it stays `PENDING` and does not count anywhere. Editing the review starts again from zero.
- **Edits:** a changed comment (or changed stars, while the feature is on) sets the review back to `PENDING` and raises `commentRevision`. An answer for an older revision is dropped. Deleted and pending reviews contribute nothing.
- **Missing key:** reviews with a comment wait (no attempt is counted, checked again every 10 minutes) and the server logs a warning at start. Stars-only reviews still work.
- **Old records** without the new fields work; waiting ones are picked up by the cron job (10 per minute).

New review fields: `aiSource`, `aiAnalysedAt`, `commentRevision`, `sentimentAttempts`, `sentimentNextAttemptAt`, `sentimentLeaseUntil`, `sentimentLastError`. The existing `aiSentiment` and `aiConfidence` are unchanged, so recommendations read the real labels without any change.

## 3. The owner alert

Per salon (branch), two rolling windows of 7 days by review creation time: the current window (last 7 days) and the one before it. A label counts as `POSITIVE = 1`, `NEUTRAL = 0.5`, `NEGATIVE = 0`.

- **Rule A, three negatives:** 3 or more `NEGATIVE` reviews in the current window.
- **Rule B, decline:** at least 3 analysed reviews in each window, a previous average above 0, and current average at most 0.8 times the previous average (a 20% fall). Example: 0.75 to 0.60 qualifies. A zero baseline only disables this test.
- If both are true, rule A is reported.
- **Start condition:** at least one review of the current window must have been created at or after `M7_SENTIMENT_FROM`. Older reviews are counted but can never start an alert alone, so a rollout does not alert for old reviews. If the variable is empty, alerts are off (classification still runs).
- **Cooldown:** after an alert the salon is quiet for 24 hours. The cooldown is reserved atomically before the alert is created, so checks at the same moment make one alert. After the cooldown the same set of reviews does not alert again; a new qualifying set is needed (each alert stores a signature of the reviews that caused it).
- **When it is checked:** right after each review result is saved (normally seconds after the review), and by a cron job every 5 minutes (window turnover).
- **Demo (ticket):** two negative reviews that already exist, then one new negative review written after `M7_SENTIMENT_FROM`: the third one raises rule A.

### What the owner receives

- **Notification** type `SENTIMENT_ALERT`, title "Review trend alert", text "Your salon's review trend needs attention." No review text, names or counts on the lock screen. `data = { alertId, branchId, rule, recipientRole: "OWNER" }`; the push data has `branchId` and `alertId`. `bookingId` of the notification row holds the alert id (so there is one message per alert).
- **Email** (Nodemailer, the existing Mailtrap sandbox for now, so the mail shows in the Mailtrap inbox): the salon name and the same message, no review text. A failed email is retried by the cron job up to 3 attempts in total, and it never repeats the push.
- The alert goes to the **current** owner of the salon (read again at delivery). A deleted owner account gets nothing.

### What the owner does

The alert is an early warning. The owner opens the app, reads the latest reviews of that salon (`GET /api/owner/reviews?branchId=...`, existing), finds the cause (a barber, a service, waiting time) and acts on it, for example by talking to the barber. There is no reply-to-review feature yet.

Alerts are stored in the collection `sentimentalerts` (rule, stats, notification id, email status); the cooldown state is in `branchsentimentstates`.

## 4. Settings (repo-root `.env`, set by hand)

| Variable | Meaning |
| --- | --- |
| `M7_SENTIMENT_ENABLED` | Switch (default false). Off: reviews stay `PENDING`, no alerts. |
| `DEEPINFRA_API_KEY` | Key with the `inference` scope. Server only. |
| `DEEPINFRA_MODEL` | Optional. Default `Qwen/Qwen2.5-72B-Instruct`. |
| `M7_SENTIMENT_FROM` | Time (ISO, for example `2026-12-28T00:00:00Z`) from which new reviews may start an alert. Empty: alerts off. |

## 5. Known limits

- Names written inside a comment cannot be redacted (only emails, links, phone numbers and codes are).
- A review that fails 5 times stays `PENDING` until it is edited.
- The email goes to the Mailtrap sandbox until a real SMTP service is set up.
- Stars-only reviews now count in the alert numbers (decision of the team).

## 6. Code map

`config/sentiment.js`, `services/sentiment/sentimentService.js`, `model/sentimentAlertModel.js`, `model/branchSentimentStateModel.js`, `repository/sentimentAlertRepository.js`, review fields and queries in `model/reviewModel.js` and `repository/reviewRepository.js`, hooks in `services/review/reviewService.js`, cron entries in `utils/cronJob.js`, notification in `services/notification/notificationService.js`, email in `utils/emailMailTrap.js`.

Tests: `tests/unit/sentimentAnalysis.test.js` (31). The shared test setup now clears every `M7_*`, `N8N_*` and `DEEPINFRA_*` variable before each test, so the real `.env` can never switch a feature on or call n8n or DeepInfra from a test.
