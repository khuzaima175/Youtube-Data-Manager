# How YT Tracker Works

This page explains every rule in plain English. There are no secret scores or made-up numbers.

## 1. Usual views

For every channel, **usual views** is the middle value (median) of its **last 30 long videos** that are at least **7 days old**.

- Shorts are excluded so they don't skew long-video averages.
- Videos younger than 7 days are normally marked **"Too new to judge"** so fresh uploads never look like flops (see Early Breakouts below for the one exception).
- We use the median instead of an average so one viral video cannot fool the number.

## 2. What counts as a Hit

A **Hit** is any long video (at least 7 days old) that got **at least 2×** its own channel's usual views.

- A small channel that usually gets 800 views has a Hit at 1,600 views.
- A big channel that usually gets 10,000 views has a Hit at 20,000 views.
- **Early breakouts:** a long video that is at least **2 days old** and has *already* cleared **2×** its channel's usual views also counts as an early breakout hit.

This makes hits fair across big and small channels. To keep fresh winners above dusty old uploads, YT Tracker also computes:

- **Age-adjusted lift:** weights views using `age^0.40` so newer hits don't lose unfairly to 3-year-old videos.
- **7-day snapshot velocity:** tracks views gained across recent daily snapshots (`views_gained_7d`) to flag active spikes.

## 3. How ideas are built

1. We collect all Hits from the **other** channels you follow. Your own channel is never counted as proof.
2. We group similar Hits into video ideas using:
   - **Semantic clustering (when Gemini is configured):** 768-dim `gemini-embedding-2` vectors, **mean-centered** across your niche so unrelated videos don't collapse together. Cosine similarity thresholds are **0.46** (cluster), **0.44** (attempts), and **0.50** (coverage), with raw fallbacks (**0.72 / 0.67 / 0.70**) when fewer than 8 embeddings exist.
   - **Lexical clustering (fallback without Gemini):** strips tracked channel names and filler words, then groups Hits using titles, tags, descriptions, and shared 2–3 word phrases.
3. To avoid survivorship bias, we count **both Hits and total attempts** on each topic to calculate an honest **Win Rate** (plus a Bayesian smoothed win rate) and collect lower-performing videos on the same topic for contrast.
4. For each group, we check your loaded catalog (semantically when embeddings exist, plus title/tags) to answer **"Have you made it?"**:
   - **You made N videos on this** (with links to watch them)
   - **Not found in your X videos**
   - **Not sure** (shown when your full video list hasn't loaded yet — requires at least 40 loaded videos or your full channel count to trust "Not found")
5. Separately, any of **your own** Hits become **"⭐ Your hit, do it again"** ideas for a Part 2.

## 4. Idea labels

Labels are strictly earned (never fallbacks) and **can stack** (for example, an idea can be both **Gap** and **Getting popular**):

- **🎯 Gap:** **2 or more** other channels had a Hit **OR 3 or more** proven Hits on other channels, and it was not found in your videos.
- **⭐ Do it again:** one of your own long videos got at least 2× your usual views.
- **📈 Getting popular (`rising`):** any of the following is true:
  - at least 1 Hit in the last 30 days matching or beating the prior 60-day pace (`hits_last_30 >= hits_prev_60 / 2`),
  - an active 7-day velocity spike or early breakout,
  - strong 90-day momentum (`hits_last_90 >= 2` and beating the prior 90 days, or `hits_last_90 >= 3` and at least 75% of the prior 90 days).
- **🔁 Always popular (`popular`):** Hits on **3 or more** other channels in the last 6 months (180 days), **OR 3 or more** Hits spanning at least **180 days** (proven evergreen longevity).

When multiple labels are earned, priority for the primary pill is **Gap → Do it again → Getting popular → Always popular**. If none apply, it simply says **Worth checking**.

## 5. Proof strength

- **Strong:** 3 or more Hits from 2 or more channels.
- **Some:** 2 Hits, or 3 or more Hits from 1 channel.
- **Weak:** 1 Hit (hidden by default behind a toggle).

## 6. Title Checker

Instead of a fake 0–100 score, the Title Checker shows 5 plain checks:

1. Fits on a phone screen (60 characters or fewer).
2. Main topic word is in the first half.
3. Different from your past video titles.
4. Says what the viewer gets (e.g. "for beginners", "mistakes", or a number).
5. No ALL CAPS shouting or too many symbols.

It also shows an approximate phone preview and real Hit titles on the same topic.

## 7. Channel & Video Analytics Metrics

Every tracked channel page calculates honest, transparent metrics from its loaded videos and channel stats:

- **Views / Sub (%):** a channel's **usual views ÷ subscribers × 100**, showing how actively its audience watches typical uploads (15%+ is highlighted as strong audience health).
- **Hit Rate (2×):** percentage of eligible long videos (7+ days old, plus early breakouts) that reached at least **2× usual views**.
- **Daily Pace (`views/day`):** lifetime views divided by video age in days, alongside **age-adjusted pace** (`× age pace`) so newer and older uploads can be compared fairly.
- **Engagement Rate (%):** combined **(likes + comments) ÷ views × 100**, shown alongside individual **like rate (%)**, **comment rate (%)**, and each video's **delta vs. channel average** (`+ / - vs avg`).
- **Cadence & Length:** recent long-video upload pace (**uploads / month** across up to the last 20 long videos) plus average long-video length and long vs. Shorts counts.
- **Filtered Slice Summary:** whenever you filter by Long/Shorts/Hits or search titles, the video list shows the live **median views**, **average engagement**, and **hit count** for the matching videos.
