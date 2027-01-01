# Supplementary production smoke test, 1 January 2027

Three live analyses in the public app, https://briefready-0rbe.onrender.com. ChatGPT (OpenAI)
submitted the requests in a browser and judged the results.

**These are observations, not an accuracy benchmark:**

- They are not part of the [comparative evaluation](VALIDATION.md#comparative-evaluation-31-december-2026),
  and must not be combined with its figures.
- An AI judged them. ChatGPT also gave guidance during BriefReady's development, so this is not
  independent or human validation.
- The findings below are ChatGPT's record of what the page showed, in short form. Raw API responses were not
  captured.
- All requests are made up. Three cases cannot show how often anything works or fails.

## Summary

| | Museum website | Library kiosk | Volunteer scheduling | Total |
| --- | --- | --- | --- | --- |
| Confirmed | 7 | 3 | 6 | 16 |
| Unclear | 0 | 2 | 1 | 3 |
| Missing | 2 | 1 | 1 | 4 |
| Findings | 9 | 6 | 8 | 23 |
| Displayed excerpts that match the request | 7 of 7 | 5 of 5 | 7 of 7 | 19 of 19 |

There were three analysis requests, with no retries or visible provider errors. One error of
classification was observed, in the first case. A matching excerpt does not prove that its
interpretation is right, and the record does not say whether requirements were missed.

## Case 1: museum website

> We need a public website for our fictional museum. It must list current exhibitions and provide a downloadable visitor guide PDF. No ticket sales or visitor accounts. We already have exhibition photos. A dark theme would be nice but is not essential.

| ID | Finding | Status | Kind |
| --- | --- | --- | --- |
| REQ-001 | Public museum website | Confirmed | Required |
| REQ-002 | List current exhibitions | Confirmed | Required |
| REQ-003 | Downloadable visitor guide PDF | Confirmed | Required |
| REQ-004 | No ticket sales | Confirmed | Excluded |
| REQ-005 | No visitor accounts | Confirmed | Excluded |
| REQ-006 | Exhibition photos are already available | Confirmed | Required. **Wrong: this is background information, not work to do** |
| REQ-007 | Dark theme | Confirmed | Optional |
| REQ-008 | Hosting platform or domain | Missing | |
| REQ-009 | Visual branding or design style | Missing | |

## Case 2: library reservation kiosk

> We need a reservation kiosk for a fictional library. Visitors must be able to reserve study rooms. The kiosk must operate with no network connection at all. Every reservation must be checked against the central server in real time before it is accepted. No payments.

| ID | Finding | Status | Kind |
| --- | --- | --- | --- |
| REQ-001 | Library reservation kiosk | Confirmed | Required |
| REQ-002 | Visitors can reserve study rooms | Confirmed | Required |
| REQ-003 | Operation without any network connection | Unclear | |
| REQ-004 | Real-time central-server reservation checks | Unclear | |
| REQ-005 | No payments | Confirmed | Excluded |
| REQ-006 | Operating system or hardware platform | Missing | |

Both conflicting requirements stayed unresolved and were linked to the same priority question, in the
app's words:

> How can the kiosk perform real-time checks against the central server if it must operate with no network connection at all?

## Case 3: volunteer scheduling application

> We need a volunteer scheduling web app. Volunteers must view available shifts. The budget must not exceed $2,400. Launch by 15 March 2027. Add SMS reminders only if total cost stays within budget. Do not collect home addresses. We have not chosen who manages shift changes.

| ID | Finding | Status | Kind |
| --- | --- | --- | --- |
| REQ-001 | Volunteer scheduling web app | Confirmed | Required |
| REQ-002 | Volunteers can view available shifts | Confirmed | Required |
| REQ-003 | Maximum budget of $2,400 | Confirmed | Background, a constraint |
| REQ-004 | Launch by 15 March 2027 | Confirmed | Timeline constraint |
| REQ-005 | SMS reminders only if total cost stays within budget | Confirmed | Conditional |
| REQ-006 | Do not collect home addresses | Confirmed | Excluded |
| REQ-007 | Responsibility for managing shift changes | Unclear | |
| REQ-008 | Hosting provider or deployment platform | Missing | |

The project title was edited successfully. Completing the conditional SMS item in the checklist did not
change the progress of the required deliverables.
