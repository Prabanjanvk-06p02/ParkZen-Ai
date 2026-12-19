# Three-minute live demonstration

## Before the clock starts

Open [the stage instance](http://127.0.0.1:5189/) after starting the rehearsal command in the installation guide. Choose **Driver profile → Reset Demo → Confirm reset of shared demo data**. Confirm **Severe congestion in Sitabuldi**, car, dry weather, 32 °C, Variety Square first with 24 free spaces. Keep the map on Schematic. Open a second tab at /operator. Set the projector to 100% browser zoom. The simulator uses a separate fixed dataset, so the parking closure in the driver screen will not contaminate the comparison.

## 0:00–0:25 · Start at the destination

**Show** the red boundary on the driver map. Select **Direct journey**, then the ParkFlow comparison.

“Imagine it’s Saturday evening and you’re going to Sitabuldi. Arriving at the pin still leaves a question. Where will you park? ParkFlow compares the entire trip, including the search, the entrance queue and the final walk. These are simulated conditions.”

## 0:25–0:50 · Explain one recommendation

**Open** the chevron beside Variety Square. Show the forecast and score breakdown. Close the panel.

“The site has to be outside the destination zone. We check the walking route from the exit, not just the distance on the map. Tonight the limit is 600 metres. The forecast estimates what might remain when I arrive. Only the booking ledger can commit a space.”

## 0:50–1:15 · Prove that the hold changes inventory

**Click** Navigate & hold. Switch to Operator and point to the incoming count. Return to Driver map.

“That incoming driver is me. The virtual hold reduces availability immediately, even before I reach the gate. This operator view receives a change notification and reads the updated ledger. A physical bay still depends on staff honouring the hold.”

## 1:15–1:40 · Handle a failure

**Click** Simulate parking closure. Accept the first **Switch to** suggestion, then **Check in · demo**, **Return to vehicle** and **Check out**.

“The facility just closed. I can accept another eligible lot. The old hold and new hold change in one transaction. This accelerated check-in is a demo shortcut. In a pilot an operator would verify arrival.”

## 1:40–2:20 · Run the controlled comparison

**Click** Run Judge Demo. Use the expand button beside Pause. Around minute seven, pause briefly, point to the orange traffic and green hub assignments, then resume. Press Escape when the replay finishes.

“Both maps use the same 100 starting points, departure times and initial occupancy. The left strategy reaches the market and searches. The right assigns peripheral spaces before arrival. Amber and red mark busy segments. Blue dots are people walking. Changing playback speed leaves the trip events unchanged.”

## 2:20–2:45 · Read the result honestly

**Show** Trip outcomes and Parking utilisation. On the default seed, read the figures below only if the screen agrees.

“Here 83 conventional journeys completed and 17 went unserved. ParkFlow completed 100. The average among completed trips was about 36 minutes versus 14. The conventional search stops after five failures. This is a controlled synthetic example, not an observed reduction in city traffic.”

## 2:45–3:00 · Challenge the model

**Select** Heavy rain and drag the timeline to the end. Show the unserved count.

“At 250 metres, no peripheral walk qualifies. Zero driving here means rejected requests. Our next step is a supervised trial measuring both completion and time to the door.”

## Recovery and repeat

- If behind schedule, use End on the focused timeline to jump to final metrics. Exit presentation mode before changing scenarios.
- If imagery fails, use Schematic. If the API disconnects, restore the local process and select Reconnect.
- If the scenario differs, **Run Judge Demo** restores seed 2027 and the default 100 requests. The circular arrow rewinds the current replay only.
- After each presentation, reset the shared demo through Driver profile. Close other demo sessions first if anyone else is actively using them. Confirm that history and points clear and the starting availability returns to 24.

