# Plan: make the contact form send email

## Problem

The contact form on the home page only builds a `mailto:` link (`handleContactSubmit` in `src/components/pages/home/home.js`). It opens the visitor's email app instead of sending a message to me. The site is static on GitHub Pages, so there is no backend to send mail.

## Choice

Web3Forms. It has a free tier (about 250 submissions a month, check the pricing page), needs no account for visitors, and works with a plain `fetch` POST and no SDK.

Other options considered: Formspree (smaller free tier), EmailJS (needs an SDK and three IDs), and my own backend with a Cloudflare Worker and Resend (too much setup for this).

## Steps

1. Get a free access key at web3forms.com. The key is sent to my email.
2. In the Web3Forms dashboard, restrict the key to marqed.it if the option exists.
3. Replace `handleContactSubmit` with a `fetch` POST to `https://api.web3forms.com/submit` that sends the access key, name, email and message.
4. Show real states: sending, sent, and error. Clear the form after success. On error, show a `mailto:` fallback link.
5. Add a hidden honeypot field to cut down on spam.
6. Update the text under the form, which currently says the message stays in the email app.
7. Build and test locally with a real submission, then commit and deploy with `npm run deploy`.

## Notes

- The access key is public in the frontend code. Anyone can copy it and send spam, so the domain restriction and honeypot matter.
- Do not commit anything private. The key is meant to be public, but my email address should not go into the repo beyond what is already there.

## Status

- [x] Plan written
- [x] Access key created
- [x] Code changed (home.js: fetch to Web3Forms, sent and error states, honeypot, new text)
- [ ] Tested locally
- [ ] Deployed
