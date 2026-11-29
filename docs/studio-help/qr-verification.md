---
id: qr
title: QR verification
group: design
order: 30
summary: Every card carries a QR code that proves it is genuine.
keywords: qr, verify, verification, code, scan, fake, genuine, replaced, withdrawn, link
links: design/qr#qr
---
Every report card has a QR code and a short verification code, such as 7KQ2-M9TX-4BHD-ZR0C. Anyone can scan it to check that the card is genuine.

## What a scan shows {#qr}

Scanning opens the school's verification page for that exact card. It shows:

- the school, the learner's initials, the class and the term;
- the date the card was issued;
- the status: **valid**, **replaced** or **withdrawn**.

It never shows marks, full names or other personal details.

## When a card is reopened {#replaced}

If an approved card is reopened and approved again, the new card gets a new code. The old code then says **replaced**, so an out-of-date printout cannot pass as the latest one.

## In the Studio {#preview}

The QR code you see while designing is a sample. Real codes are made when a card is approved. You can change the size and position of the QR block, but you cannot hide it.

## Typing a code {#typing}

People without a camera can open the verification page and type the code. Upper or lower case both work, and the dashes are optional.
