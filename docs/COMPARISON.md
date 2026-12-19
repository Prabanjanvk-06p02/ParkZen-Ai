# Comparison with conventional navigation

**Scope** · Conventional means the destination-first strategy in this codebase. Commercial navigation tools may also show parking, estimate traffic or integrate with reservations. No commercial product was tested.

| Decision | Conventional simulation | ParkFlow simulation |
| --- | --- | --- |
| Initial target | Market destination | Eligible peripheral hub |
| Availability | Discovers a full facility at the gate | Checks current ledger and holds while en route |
| Parking choice | Closest remaining routed walk | Drive, gate queue, routed walk, utilisation and exposure |
| Conditions shared | Same demand, network, weather and site capacities | Same demand, network, weather and site capacities |
| Failure | Adds two minutes per failed attempt and stops after five or sooner if no options remain | Can reject before driving. A closed gate triggers another attempt |
| End of journey | Walk from parking exit | Walk from parking exit |

## Reproducible results

The engine uses 100 simultaneous car requests and seed 2027. Each variation changes one setting from the dry 32 °C baseline. Both arms have nine starting facilities. The comparison uses the same eligibility limit on walking distance.

| Scenario | Conventional completions | ParkFlow completions | Conventional mean min | ParkFlow mean min |
| --- | ---: | ---: | ---: | ---: |
| Default | 83 | 100 | 35.68 | 13.89 |
| Variety Square closes at minute 4 | 79 | 100 | 35.78 | 15.02 |
| Traffic multiplier 2 | 83 | 100 | 41.02 | 14.57 |
| Half capacity | 40 | 96 | 33.92 | 14.28 |
| Heavy rain | 2 | 0 | 17.43 | No completed trips |

The default run logged 100 versus 0 vehicles exposed to the market zone and 353.74 versus 112.42 vehicle km. The means include completed journeys only. A strategy can appear faster when slower journeys fail. With heavy rain, no ParkFlow vehicle drives because none qualifies. Calling that a 100% improvement would be misleading.

## What the comparison establishes

Under these rules, reserving peripheral supply can change the simulated routes, completion rate and approach load. The model gives ParkFlow advance knowledge and a commitment mechanism. It combines those effects and cannot identify the contribution of any one component. The driver screen's direct journey uses a separate assumed search duration. Its estimate is not the simulation mean.

## Fairer next experiment

Compare destination-first, advance parking with identical information but no load balancing, and full ParkFlow. Randomize matched time blocks where practical, record weather and events, and count visitors who never use the app. Publish completion within a fixed time window, time to abandonment, median and 90th-percentile door time, walking distance, gate refusals and boundary traffic on both the target and neighbouring streets. Report uncertainty and subgroup outcomes before claiming impact.
