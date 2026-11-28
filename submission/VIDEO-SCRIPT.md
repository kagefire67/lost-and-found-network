# Demo video script (under 2 minutes)

> The rules require that **you narrate** the video and that it is not AI-generated.
> Below are suggested lines and shots. Say them in your own words. Record the screen of
> the hosted site in a browser (for example with OBS or the Windows Snipping Tool's
> video mode), then record your voice.
>
> Before recording: open the home site in a private window. Demo items reset themselves
> an hour after being claimed or locked, or staff can unlock them on the staff page.
> Practise once, because consent cards and model replies take a few seconds. Cut the
> waiting in editing.

| Time | On screen | You say |
|---|---|---|
| 0:00–0:20 | Home page, header visible | "Lose something in a city and you have to call every organisation: the taxi company, the metro, the mall. In Dubai alone, taxis logged over a hundred thousand lost items last year. Lost and Found Network is one report that checks every desk at once. Why agents? Because there is no central database: each organisation keeps its own data on its own server, and any person's agent can ask any desk." |
| 0:20–0:35 | Type: *I lost a black leather wallet on Tuesday evening, mall then taxi home.* Three consent cards appear; click **Allow** on each. | "I describe it in plain words, in English or Arabic. Before contacting each desk, it asks me, and shows exactly what is sent: just 'black wallet, these dates, mall'." |
| 0:35–0:50 | Results: Sandline Taxi ST-1042, Creekline Metro CM-2207 and Oasis Mall OM-50112, each with questions | "Three places, three different systems, one search. Notice they never describe the items. They only ask questions only the owner could answer." |
| 0:50–1:05 | Answer: *ST-1042: gym card, my initials MS, red lining.* Allow; result says **match**. | "I answer for the taxi wallet. The desk's own server checks the answers privately. No AI is involved in that check, so it can't be talked into a match." |
| 1:05–1:20 | Say *claim it*. The claim dialog: "Share your contact with Sandline Taxi only?" Fill in and share. The claim code appears. | "To claim, my name and phone go only to that one desk, typed in this dialog, which the AI never sees. I get a one-time code to show with my ID." |
| 1:20–1:35 | New private window. Wrong answers to ST-1043 three times: no match, no match, **locked**. Switch to the staff page: the alert. | "Now a scammer guessing. Two wrong tries, then the item locks and staff get an alert. It never says which answer was wrong." |
| 1:35–1:45 | Browser DevTools → Network on the desk's `.network.json` or responses (no item details), or the public network file | "And the secrets never reach the browser: the public files and every response hold only IDs and questions." |
| 1:45–1:58 | The three desks' `desk.config.json` side by side: `"adapter": "builtin"`, `"csv"`, `"mock-vendor"`. Then the staff page logging an item. | "Lost and found is a world of islands. Every place keeps its own system: a staff page, a spreadsheet, or vendor software. Our adapters translate, so anyone can join. That's Lost and Found Network." |

Tips:
- Use the demo answer sheet in the README.
- Keep the total under 2:00. YouTube counts the full length.
- Show the browser, as the rules ask: the live hosted URL in the address bar.
