---
name: Montra mobile
description: The Montra phone app in the website's colours, light or dark with the phone, and view-only; one number in front of a horizon made of the owner's own cash outlook.
colors:
  accent: '#1d1d1f'
  accent-ink: '#ffffff'
  positive: '#17794b'
  negative: '#c2352b'
  canvas: '#f5f5f7'
  surface: '#ffffff'
  raised: '#ffffff'
  sunken: '#f2f2f4'
  hover: '#ececef'
  pressed: '#e3e3e7'
  selected: '#ffffff'
  control: '#86868b'
  line: '#e5e5e8'
  line-soft: '#efeff1'
  line-strong: '#d2d2d7'
  ink: '#1d1d1f'
  ink-2: '#424245'
  muted: '#67676c'
  faint: '#a1a1a6'
  chart: '#2c2c2e'
  chart-2: '#8e8e93'
  chart-track: '#ececef'
  dark-accent: '#f5f5f7'
  dark-accent-ink: '#1d1d1f'
  dark-positive: '#5cc08b'
  dark-negative: '#f08a7e'
  dark-canvas: '#0b0b0c'
  dark-surface: '#161618'
  dark-raised: '#1f1f21'
  dark-sunken: '#111113'
  dark-hover: '#262628'
  dark-pressed: '#303033'
  dark-selected: '#2a2a2d'
  dark-control: '#7c7c80'
  dark-line: '#262628'
  dark-line-soft: '#1c1c1e'
  dark-line-strong: '#3a3a3c'
  dark-ink: '#f5f5f7'
  dark-ink-2: '#c7c7cc'
  dark-muted: '#98989d'
  dark-faint: '#5a5a5e'
  dark-chart: '#ededf0'
  dark-chart-2: '#8e8e93'
  dark-chart-track: '#2a2a2d'
typography:
  balance:
    fontFamily: 'Geist_600SemiBold'
    fontSize: '50px'
    fontWeight: 600
    lineHeight: '58px'
    letterSpacing: '-1.8px'
    fontFeature: '"tnum", "lnum"'
  large-title:
    fontFamily: 'Geist_600SemiBold'
    fontSize: '34px'
    fontWeight: 600
    lineHeight: '41px'
    letterSpacing: '-0.9px'
  figure:
    fontFamily: 'Geist_600SemiBold'
    fontSize: '28px'
    fontWeight: 600
    lineHeight: '34px'
    letterSpacing: '-0.6px'
  title:
    fontFamily: 'Geist_600SemiBold'
    fontSize: '20px'
    fontWeight: 600
    lineHeight: '25px'
    letterSpacing: '-0.35px'
  headline:
    fontFamily: 'System'
    fontSize: '17px'
    fontWeight: 600
    lineHeight: '22px'
  body:
    fontFamily: 'System'
    fontSize: '17px'
    fontWeight: 400
    lineHeight: '22px'
  callout:
    fontFamily: 'System'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: '21px'
  subhead:
    fontFamily: 'System'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: '20px'
  footnote:
    fontFamily: 'System'
    fontSize: '13px'
    fontWeight: 400
    lineHeight: '18px'
  caption:
    fontFamily: 'System'
    fontSize: '12px'
    fontWeight: 400
    lineHeight: '16px'
rounded:
  control: '12px'
  field: '14px'
  panel: '22px'
  sheet: '28px'
  pill: '999px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
  xl: '20px'
  xxl: '28px'
components:
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.accent-ink}'
    typography: '{typography.headline}'
    rounded: '{rounded.pill}'
    height: '54px'
  button-retry:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '0 20px'
  shortcut-disc:
    backgroundColor: '{colors.hover}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    size: '54px'
  business-pill:
    backgroundColor: '{colors.hover}'
    textColor: '{colors.ink}'
    typography: '{typography.subhead}'
    rounded: '{rounded.pill}'
    height: '36px'
    padding: '0 16px'
  avatar-disc:
    backgroundColor: '{colors.hover}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    size: '38px'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.panel}'
    padding: '16px'
  field-input:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.field}'
    height: '54px'
    padding: '0 16px'
  list-row:
    textColor: '{colors.ink}'
    padding: '10px 16px'
    height: '64px'
  category-tile:
    backgroundColor: '{colors.sunken}'
    textColor: '{colors.ink-2}'
    rounded: '{rounded.pill}'
    size: '44px'
  category-ring:
    rounded: '{rounded.pill}'
    size: '60px'
  month-selected:
    backgroundColor: '{colors.selected}'
    rounded: '{rounded.control}'
  segment-selected-android:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
  notice:
    backgroundColor: '{colors.hover}'
    textColor: '{colors.ink}'
    rounded: '{rounded.field}'
    padding: '12px'
---

# Design System: Montra mobile

## Overview

**Creative North Star: "The Owner's Horizon"**

Montra opens onto a horizon made of its owner's own cash outlook, with one number in front of it. Rows of dots recede across the top of the page; the nearest ridge is the real balance line, solid for what happened and dotted for the 90 days ahead. A sentence says whether the cash holds. Words and pictures carry the rest, and exact amounts wait one tap away.

The app is a view-only companion to the web app, for iOS and Android, in English and Bulgarian. It wears the website's colours exactly (apps/web src/styles/index.css): the light palette or its dark mirror. Settings → Appearance offers Light, Dark and System as the website does; System, the default, follows the phone. The platform does the platform's work: system tab bar, search, sheets, navigation headers and symbols, with the segmented control drawn per platform. Montra brings the horizon, the ringed category faces, the dot gauge and Geist.

The owner asked for the feeling of Revolut's app, not a copy: a centred balance, round shortcuts and quiet cards under an atmospheric horizon are the shared vocabulary. Then the owner asked that the app copy the website's colours (2026-12-03), so the palette is the website's monochrome and Revolut's colours stay out.

**Key Characteristics:**

- The website's palette: grey page and white cards in light, near-black and charcoal in dark, following the phone.
- One figure leads a screen; sentences, rings and dots say the rest.
- A dot-field horizon shaped by real data is the signature.
- Ink is the emphasis; green and red speak only about money and limits.
- Every category has a face: its symbol on a quiet tile, as on the website.
- Mostly view-only: the two ways to change the books are the ones the owner asked for, MAI's Apply and adding a transaction (with its receipt) from Transactions' +. Nothing in the app edits or deletes a record by hand.

## Colors

The website's monochrome, in its light palette and its dark mirror, with two money colours. Every value below is copied from apps/web src/styles/index.css and nothing is added; the dark mirror carries the `dark-` prefix. Pages are flat: no gradients or glows.

### Primary

- **Ink** (accent): the primary button, the selected tab, the selected segment's check. Text on it is accent-ink. In dark the accent turns near-white and its text near-black.

### Secondary

- **Money-In Green** (positive): amounts that came in and a month that ended ahead. Expense amounts stay ink with a minus sign.
- **Money-Out Red** (negative): a month that ended behind, a budget past its limit (ring, gauge dots, status words, history bar), and cash forecast below the warning level or zero.

### Neutral

- **Hover and Pressed** (hover, pressed): the website's secondary button. Round shortcuts, the Home and Settings initials, the business pill, account-type pills, the sign-in error notice, loading bars and the Android segmented track; Pressed is the same button held down.
- **Selected** (selected): the thumb of a segmented control and the selected month, as on the website.
- **Control** (control): the outline of each sign-in field, which sits on Raised as the website's inputs do.
- **Canvas** (canvas): the ground of every screen, the sticky day headings, the Android compact bar.
- **Surface** (surface): every card, list and sheet: white in light, charcoal in dark.
- **Raised, Sunken, Hover** (raised, sunken, hover): the retry button; category tiles in light (hover in dark), the empty-state disc and the Android tab bar; the error disc, Settings icon discs and the Android tab indicator.
- **Ink, Ink 2, Muted, Faint** (ink, ink-2, muted, faint): reading text and the hero's figures, quieter sentences and category symbols, labels and chevrons, the Android segmented outline.
- **Hairlines** (line, line-soft, line-strong): the navigation border, the detail screen's field separators, the budget limit line, and unlit gauge dots.
- **Chart Ink, Chart Grey, Chart Track** (chart, chart-2, chart-track): the outlook line and money-in bars, money-out bars, the unfilled part of a ring. As on the website, charts are ink and grey, never green.

### Named Rules

**The Website Colour Rule.** The phone app uses the website's palette and nothing else: the light palette or the dark mirror, by the reader's choice in Settings (Light, Dark, System) or, by default, the phone's. A new colour starts on the website first.

**The Money Colour Rule.** Green means money in. Red means money out on balance, or a limit crossed (a budget, the warning level, zero). Nothing else is green or red: errors are ink on Hover, sign-out is a plain row, and there is no amber state. A budget close to its limit or ahead of pace is said in plain words.

**The Monochrome Atmosphere Rule.** The glow, the dots and the ridge are ink and greys. Colour enters only as money.

**The Quiet Category Rule.** A category is told by its symbol and name, on a quiet tile, as on the website; categories never get a colour of their own.

## Typography

**Display Font:** Geist SemiBold (600)
**Body Font:** the platform's system face (San Francisco on iOS, Roboto on Android)

**Character:** Geist, tight and semibold, is Montra's voice for figures and titles; the system face reads everything else as the phone's own text does. The steps follow iOS's text styles and scale with the reader's text size.

### Hierarchy

- **Balance** (600, 50/58): the one leading figure, Home's balance and Cash flow's profit; shrinks to fit one line. Home's cents follow in Figure at Hero Muted.
- **Large Title** (600, 34/41): the amount inside the dot gauge, a transaction's amount, the sign-in and set-up titles. Transactions and Settings use the platform's large title in Geist.
- **Figure** (600, 28/34): the balance's cents and the profile initial.
- **Title** (600, 20/25): section headings, card titles, the profile name.
- **Headline** (600, 17/22): status sentences, hero screen titles, the primary button.
- **Body** (400, 17/22): field text and explanatory paragraphs.
- **Callout** (400 to 600, 16/21): row names at 600, row amounts at 500.
- **Subhead** (400 to 600, 15/20): labels above a figure, second lines, day headings, pills.
- **Footnote** (400, 13/18): categories under a row name, settings group titles, hints.
- **Caption** (400 to 600, 12/16): shortcut and face names, chart months.

### Named Rules

**The Tabular Rule.** Amounts, dates and counts use tabular lining figures everywhere.

**The Words First Rule.** A screen leads with a sentence or a picture and few figures. Status is always said in words, so colour is never the only signal.

**The Sentence Case Rule.** Labels, headings and buttons are sentence case in both languages; figures carry the hierarchy by size, not by capitals.

## Layout

One column with 16 at the sides (20 on sign-in and the set-up screen) and 12 between cards. Cards pad 16 or 20; list rows are at least 64 tall with a 44 face, 12 of gap and 10 above and below. A section heading sits 12 above its card, with 16 of extra air above the heading.

Home, Budgets and Cash flow share one hero screen: centred content on the page, scrolling back and fading while its title and figure hand off to a 50-tall compact bar (blurred on iOS, canvas on Android). A screen that fits has no hand-off.

Home holds one number, the business pill, the horizon with its sentence, four round shortcuts in equal columns, and one budget card with at most four ringed faces. The ridge is 15.5% of the window's height, held between 84 and 150, so a short phone gives the horizon's space back.

Transactions is the exception where amounts are the content: a day-grouped feed with sticky headings, the platform's search, and the segmented control. Upcoming payments on Cash flow show amounts for the same reason, three at first and the rest behind See all.

Targets are at least 44pt on iOS and 48dp on Android, by size or by hit area. Above a text scale of 1.35 a transaction's amount moves under its words. Both languages must fit: names take two lines on Home, and leading figures shrink to one line.

### Named Rules

**The One Number Home Rule.** Home shows the balance and no other amount. Anything else on Home is a sentence, a date in words, a shortcut or a ring.

**The One Tap Away Rule.** Exact amounts behind a ring, a sentence or a bar open in place: a budget row unfolds its amounts and six months, the chart key adds the picked month's two amounts.

## Elevation & Depth

No shadows. Depth is tonal and atmospheric: receding dot rows over the flat page, and cards one step off the page (white on grey in light, charcoal on near-black in dark). Hover lifts controls off the page; only the iOS compact bar uses a system blur. Under a scroll the hero dims to a quarter and settles to 94%, so content passes in front of it.

### Named Rules

**The No Border, No Shadow Rule.** Cards are told apart from the ground by tone. Lines appear only as hairline separators between fields, as chart references, and as the Control outline of each sign-in field.

## Shapes

Circles and soft panels. Faces, shortcuts, avatars, icon discs and gauge dots are full circles; pills are fully rounded; cards and lists are 22 corners with continuous fills; the business sheet is 28; sign-in fields, notices and selectable sheet rows are 14; a selected month is 12. Chart bars are rounded (12 wide at 6, 16 wide at 4).

The dot is the recurring mark: the horizon's rows, the dotted outlook, the gauge's arc, the key's swatches. Lines are drawn 2.5 thick with round caps. Solid always means it happened, dotted always means projected, a filled dot is today and a ring is the lowest point ahead.

## Components

### Buttons

- **Primary:** a full-width accent pill, 54 tall, accent-ink Headline text (near-black with white text in light, the reverse in dark). Dims to 60% while working.
- **Retry:** a compact Raised pill with a hairline outline, at least the touch floor tall, inside an error state.
- **Text actions:** Forgot password and See all are plain Subhead text on a full-size target.
- **Press:** every pressable settles to 97% (99 to 98.5% for rows and cards) in 90ms and springs back (damping 22, stiffness 220, mass 0.9). Under Reduce Motion it dims instead. Choices give a light haptic tick.

### Cards / Containers

- **Corner Style:** 22.
- **Background:** Surface on Canvas.
- **Shadow Strategy:** none; no border.
- **Internal Padding:** 16 for Home's budget card, 20 for the outlook card; lists pad 8 above and below their rows.

### Inputs / Fields

- **Style:** each sign-in field is its own box, never one combined panel (the owner's call, 2026-12-03): Raised, a 1 Control outline, 14 corners, 54 tall, 16 inside, 8 between boxes. Placeholders are Muted, text Ink.
- **Focus:** the outline turns Ink; the platform's caret and keyboard; next and go move through the fields.
- **Error:** a Hover notice with a warning symbol and ink text, announced to screen readers, plus a warning haptic. Never red.
- **Choices:** account type is two Hover pills; the chosen one gains a check and a 1.5 ink outline.

### Segmented control

The iOS system control in the phone's appearance; on Android the website's control: a Hover track with the chosen segment on a Selected thumb, led by a check.

### Navigation

- **Tab bar:** the platform's own, with Home, Transactions, Budgets and Cash flow. Ink marks where you are. Android uses Sunken with a Hover indicator.
- **MAI:** not a tab. It waits at Home's left edge, opened the way Revolut opens its assistant, sideways: a swipe from left to right anywhere on Home (charts excepted, they scrub) draws out MAI's orb at the left edge, halfway down (its centre 40 in), with a light haptic tap. The orb is an Ink disc, 56 across, with a soft Ink glow and five columns of Canvas dots (MAI's waveform, small); it grows from nothing in place as the finger travels (it never moves), while Home steps back slightly (97%, a little dimmer). At 42% of the width (170 at most), where letting go opens MAI, a firm tap: the glow brightens and the orb's dots stand up (a light tap if drawn back). Letting go there, or a quick flick past halfway, brings MAI out of the orb: MAI grows from 80% at the orb's point as it fades in and the orb swells and fades into it (520ms, fast then settling), while Home steps back to 92% and half its brightness; let go short and the orb springs back into the edge. A swipe from right to left on MAI folds it back into the orb with the finger, which then shrinks into the edge; its round arrow and Android's back do the same. Under Reduce Motion there is no orb or zoom: MAI fades in and out, and the taps remain. Screen readers reach it from the settings initial's "MAI" action.
- **Pushes and sheets:** a transaction and Settings are native pushes; the business list is a native form sheet with a grabber. Settings opens from the initial at Home's top left.
- **Icons:** SF Symbols on iOS, Material icons on Android, from one named set.

### Shortcut

A 54 Hover disc with a 22 ink symbol and its name beneath in Caption at 500, two lines at most. Four in a row on Home: Transactions, Budgets, Cash flow, Search.

### List row

A category face, the name in Callout at 600, a muted second line, and either the amount, a chevron, or nothing. Money in carries a plus sign and green; money out a minus sign and ink.

### Category face and ring

A quiet circle (Sunken in light, Hover in dark) with the category's symbol in Ink 2 at 46% of its size, as the website's category tiles. Where a budget is meant, a 3-wide ring surrounds it with a 4 gap: track in Chart Track, fill in ink from twelve o'clock, red once past the limit. Faces are decoration to a screen reader; the name beside them speaks.

### Dot gauge

Thirty-seven dots on an arc a little past a half circle, at most 300 across. Dots light up in ink as the month's budget is used (4.5 lit, 3 unlit) and turn red past the limit; what is left sits inside as Large Title with its label.

### Horizon (signature)

Fifteen rows of ink dots, fading as they recede, echo the nearest ridge, which is the owner's cash outlook. The page colour under the ridge keeps the words below legible. The rows drift a few points over 7 to 9 seconds and hold still under Reduce Motion or when Home is not in front. Without an outlook only resting dots show; sign-in uses a fixed decorative shape with no figures. Screen readers skip it and hear the sentence.

### Add transaction

A modal sheet from the + in Transactions' header (owner or accountant only), titled Add transaction with Cancel at the top left. First a Surface card (22 corners): a Sunken square with the receipt symbol, "Add from a receipt" as a Headline and one Muted line, then two pills side by side, Take a photo (Accent) and Choose a photo (Hover). Once a photo is picked the card shows it as a 60 × 80 thumbnail with "Reading the receipt…" and a spinner, then "Receipt", one Muted line on what was read, and Replace and Remove as text buttons. Under it the amount alone, in the balance size, centred, with a Muted "Amount in EUR" above it, and the segmented control (Money out, Money in). Then each field in its own outlined box as on sign-in (Surface, Line border, Ink when focused, Negative when wrong): description, category with the business's most used categories as Hover chips under it, and the date (the platform's compact picker on iOS, a tap that opens the calendar on Android). One full-width Accent pill, Save, ends the sheet. The transaction's page shows its receipt under the details in a Surface card, labelled Receipt; a tap opens it whole on black with a close button.

### MAI (Montra AI)

The website's Ask Montra, called MAI in the app (decided 2026-12-04: "keep the normal monochrome style of the app but give it its own special feeling"). It has no avatar and no colour of its own: its presence is Home's horizon dots gathered into a voice.

- **Top line:** "MAI" in Geist 20 at the left; at the right a round Hover button for a new conversation (once there is one) and a round Hover arrow back to Home.
- **The dots (signature):** seventeen columns of ink dots under the top line, tallest and darkest just left of centre and fading outwards, every other column half a step lower, 23% of the window's height (held between 140 and 196). They breathe while MAI waits, a wave runs through them while it reads the figures, and they flutter while it answers. They rise with the swipe that brings MAI in, fold into a 40-tall band once a conversation starts (or the keyboard is up, or the text size is past 1.3), where the middle dots keep breathing, waving and fluttering; they hold still while the conversation is being scrolled, so its glide is never cut short, and stand still under Reduce Motion or when MAI is not in front. Screen readers skip them; the step in words speaks.
- **Empty:** the greeting by first name in Figure, one Muted line on what MAI does, and the website's four questions as a 2x2 grid of Surface tiles (14 corners, no border): a 28 Hover disc with the question's symbol, then the question in Subhead 500.
- **Conversation:** a question sits right in a Hover bubble; while MAI reads, the step is said in Muted words ("Reading your figures…"); the answer is plain text on the page (paragraphs, bullets, bold), with any chart below in a Surface card drawn in ink and greys (red only for a budget gone over, or a balance under the warning level). The figures are written out above the chart, never left to be read off it: a Muted caption over each Headline amount. The balance line shows Today and Lowest (with its date, and a hollow dot on the line), plus the lowest with the change for a what-if; a finger on the line swaps them for that week's figures. The month bars show one month's Money in, Money out and Net (green or red), the latest finished month until a finger picks another; that month's bars stay full and the rest fade. A payment's effect is a ring (104 across, 12 thick, Chart Track behind): a payment out takes its share of today's balance in Chart ink and what is left is Chart 2, one coming in adds its share to the new balance (the whole ring red when a payment is more than the balance); the share sits in the middle as a Headline, Balance today, the payment and After it beside it, and under it the lowest point of the next 90 days with and without it (red below the warning level). Where money went is a ring too (96 across), the categories in shades of the chart ink from darkest, with the total beside it; each row below has its matching dot, its amount in Ink at 600 and its share. Budgets set their amounts in Ink at 600. A Muted caption says what a touch does. A proposed change is a Raised card (14 corners, hairline Line outline): a Muted "Proposed change" caption, the change as a Headline, rows of label and new value (today's value struck through in Muted beside it), then an Accent pill Apply and a Hover pill Dismiss; once applied, a check and "Applied".
- **Composer:** a Surface pill (25 corners, 50 tall, a 1 Line outline) docked above the tab bar, with the receipt symbol at its left for owners and accountants and a round send button (Accent once there is text, Hover before) that becomes Stop while answering; once there are answers, one Muted caption under it says they can be wrong (and, for owners and accountants, that changes wait for them). Round buttons reach the touch floor through their hit area. Saving a scenario is the web's alone.

### Charts

- **Reading a line:** drag sideways along a balance line (or tap it) and the week under the finger is picked: a Line Strong rule, a ringed dot and the day with its balance in words below ("Wed 30 Dec · €12,118, forecast"), with a selection tick at each new point. A vertical drag still scrolls; the pick fades 1.5 s after the finger lifts.
  Small and inline: the outlook line at 104 tall and six paired month bars (ink in, grey out, as on the website), one selected and the rest stepped back to 70%. Each draws in once (550 to 900ms, cubic-bezier(0.22, 1, 0.36, 1)) and simply appears under Reduce Motion. Charts carry a spoken summary or a spoken label per bar.

### States

Loading is breathing Hover bars in the shape of what is coming; errors and empty screens are a 48 disc with a quiet symbol, a Headline, a muted sentence, and Try again where it helps. Both are neutral in colour.

## Do's and Don'ts

### Do:

- **Do** lead with a sentence or a picture and put exact amounts one tap away.
- **Do** keep Home to one number, four shortcuts and one budget card.
- **Do** draw the horizon from the owner's real outlook: solid past, dotted future, words for the low point.
- **Do** give every category its face, and its ring wherever a budget is meant.
- **Do** use the platform's tab bar, search, sheets and symbols, and Geist only for figures and titles.
- **Do** send adding, editing, importing and set-up to the web, and say so in words.
- **Do** honour Reduce Motion, system text size and both languages on every screen.

### Don't:

- **Don't** add a light theme or an appearance switch to the phone app.
- **Don't** put a second amount on Home or fill a screen with figures; the owner's words are "do not overcrowd the app with numbers only".
- **Don't** use green or red for anything but money in, money out or a limit crossed: no red sign-out, no red errors, no amber.
- **Don't** colour the atmosphere; the glow and the dots stay ink and greys.
- **Don't** give categories colours, and don't use a colour the website does not have.
- **Don't** add, edit or delete records in the app.
- **Don't** copy Revolut's brand, colours, imagery or names; the feeling is shared, the identity is Montra's.
- **Don't** put borders or shadows on cards.
