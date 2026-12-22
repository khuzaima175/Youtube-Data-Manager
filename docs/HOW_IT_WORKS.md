# How YT Tracker Works

This page explains every rule in plain English. There are no secret scores or made-up numbers.

## 1. Usual views

For every channel, **usual views** is the middle value (median) of its **last 30 long videos** that are at least **7 days old**.

- Shorts are excluded so they don't skew long-video averages.
- Videos younger than 7 days are marked **"Too new to judge"** so fresh uploads never look like flops.
- We use the median instead of an average so one viral video cannot fool the number.

## 2. What counts as a Hit

A **Hit** is any long video (at least 7 days old) that got **at least 2×** its own channel's usual views.

- A small channel that usually gets 800 views has a Hit at 1,600 views.
- A big channel that usually gets 10,000 views has a Hit at 20,000 views.

This makes hits fair across big and small channels.

## 3. How ideas are built

1. We collect all Hits from the **other** channels you follow. Your own channel is never counted as proof.
2. We remove tracked channel names and filler words, then group similar Hits by shared 2–3 word phrases.
3. For each group, we check your loaded catalog to answer **"Have you made it?"**:
   - **You made N videos on this** (with links to watch them)
   - **Not found in your X videos**
   - **Not sure** (shown when your full video list hasn't loaded yet)
4. Separately, any of **your own** Hits become **"⭐ Your hit, do it again"** ideas for a Part 2.

## 4. Idea labels

A label is only shown when its rule is actually true:

- **🎯 Gap:** 2 or more other channels had a Hit on this, and it was not found in your videos.
- **⭐ Do it again:** one of your own long videos got at least 2× your usual views.
- **🔁 Always popular:** Hits on 3 or more other channels in the last 6 months.
- **📈 Getting popular:** more Hits in the last 30 days than in the 60 days before that (days 30–90 ago).

If none of these apply, the idea has no hype label — it just says **Worth checking**.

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
