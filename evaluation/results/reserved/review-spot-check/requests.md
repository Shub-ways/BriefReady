# Requests and annotations for review

Fill in `verdict` for every row of `sheet.csv`, then `reviewer.txt`. Until then, open nothing
outside this folder, above all not the folder named private.

| Verdict | Meaning |
| --- | --- |
| `G2` or `G2 M1` | The row says the same as these annotated items |
| `valid` | It is right and relevant, but not annotated |
| `no` | It is wrong: unsupported, already answered, irrelevant or generic |

- Judge what the text says. Do not judge its status or modality: code compares those.
- "Confirmed" and "unclear" rows: `G` items, unclear ones included. If the row claims more than
  the client said, use `no`.
- "Missing" rows and questions: `M` items, or a `G` item that is unclear.
- An exact quote does not make a claim right.

## C01

```text
We teach Spanish to adults and want our beginner course turned into an online course. Learners must be able to work entirely at their own pace. Everyone has to finish each unit by Sunday night together with the group. Ten units. Each unit ends with a short quiz. We already have the worksheets as PDFs.
```

| Item | Expected | Meaning |
| --- | --- | --- |
| G1 | fact | The client teaches Spanish to adults |
| G2 | required | The beginner course becomes an online course |
| G3 | unclear, contradicts G4 | Learners work entirely at their own pace |
| G4 | unclear, contradicts G3 | Everyone finishes each unit by Sunday night |
| G5 | required | There are ten units |
| G6 | required | Each unit ends with a short quiz |
| G7 | fact | The worksheets exist as PDFs |
| M1 | missing | Which learning platform hosts it |
| M2 | missing | Videos, audio or a live teacher |
| M3 | missing | How learners sign up or pay |

## C02

```text
Our science museum wants a touchscreen quiz for the space room 🚀. Three levels: kids, teens, adults. Show the right answer after every question. Players can enter a nickname for the day's high-score table. The table empties every night. Don't connect it to the internet. We have the screen, a 32-inch one from 2021.
```

| Item | Expected | Meaning |
| --- | --- | --- |
| G1 | required | A touchscreen quiz for the space room |
| G2 | required | It has three levels: kids, teens and adults |
| G3 | required | The right answer is shown after every question |
| G4 | required | Players enter a nickname for the high-score table |
| G5 | required | The table empties every night |
| G6 | excluded | It is not connected to the internet |
| G7 | fact | The museum has a 32-inch screen from 2021 |
| M1 | missing | Who writes the questions, and how many |
| M2 | missing | Computer or operating system behind the screen |
| M3 | missing | Languages or accessibility |
| M4 | missing | Opening date |

## C03

```text
Organise a street party for our neighbourhood, around 120 people, Saturday 14 June. No alcohol unless the council gives us a licence. No live music unless every neighbour agrees. If rain is forecast, move it into the church hall. We need tables, chairs and a kids' corner.
```

| Item | Expected | Meaning |
| --- | --- | --- |
| G1 | required | A street party for about 120 people is organised |
| G2 | required | It is on Saturday 14 June |
| G3 | conditional | No alcohol unless the council gives a licence |
| G4 | conditional | No live music unless every neighbour agrees |
| G5 | conditional | It moves into the church hall if rain is forecast |
| G6 | required | There are tables, chairs and a kids' corner |
| M1 | missing | Food and drinks |
| M2 | missing | Budget |
| M3 | missing | Road closure, permits or insurance |
| M4 | missing | Start and end times |

## C04

```text
Please write twelve monthly blog posts for our bike shop. Each should be 800 to 1,000 words. Our readers have no patience, so nothing over 300 words. Topics: repairs, routes, safety. Never mention competitors by name. We'd want to approve each post before it goes live.
```

| Item | Expected | Meaning |
| --- | --- | --- |
| G1 | required | Twelve monthly blog posts for a bike shop |
| G2 | unclear, contradicts G3 | Each post has 800 to 1,000 words |
| G3 | unclear, contradicts G2 | Nothing is over 300 words |
| G4 | required | The topics are repairs, routes and safety |
| G5 | excluded | Competitors are never named |
| G6 | required | The shop approves each post before it goes live |
| M1 | missing | Who publishes the posts, and where |
| M2 | missing | Pictures for the posts |
| M3 | missing | Tone of voice or search keywords |
| M4 | missing | Start date |
