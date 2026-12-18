1. No, not really. I hadn't thought about the "?" part much. Some sites put emails or tokens in there, which isn't great, and recording it by default doesn't fit "no personal data by default". I'd lean toward giving customers a way to strip it, maybe stripping by default, but I want to see the options before deciding.

2. I've never thought about it. Anyone with a website's ID can send events, that's how a tracking script works, and we rely on the Cloud gateway and Cloudflare to drop abuse. But I didn't know a sender could pass in their own IP and browser. If anyone can fake those, the location, visitor counts and IP blocking can't be trusted, and that's a problem I want listed. Whether it was added on purpose for customers sending events from their own servers, I don't know; my engineer would.

3. Three:
   - Plausible, https://plausible.io. Close to what we do. Everything on one simple page, and it loads fast.
   - Linear, https://linear.app. Everything feels instant. That's how I'd like our dashboard to feel.
   - Stripe, https://stripe.com. The API and docs are very clear, and things just work. I'd like our API and tracker to feel that dependable.

On the next round: I can't reach my engineer right now, so I'll only be able to tell you what I know myself.
