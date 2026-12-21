// Real-hand spots for the Multiway Drill, rebuilt from Lodge $1/2 and $1/3 footage: two coach reviews of
// stream hands, 36 "Low Stakes At The Lodge" live streams and two players' vlogs. The transcripts rarely read out every
// card, so where a card wasn't stated it has been filled in to fit the action (each spot says so).
//
// Ranges use chart notation: "AA", "AKs", "AQo", "22-JJ", "A2s-A5s", "K9o-KJo", with an optional
// weight ("AKo:0.3"). Opponents still to act carry the range they'd continue with.
// potBefore is the pot before this street's bets; heroBet is what Hero already put in on this street.
// `best` is the coach's (or the footage's, or the vlog player's) answer; `ok` lists acceptable alternatives.
var REAL_SPOTS = [
  {
    id: "kq-triple",
    source: "Lodge stream, coach review",
    title: "Three barrels after a re-raise",
    street: "river",
    line: "You opened $12 on the button with KQ, the big blind re-raised to $45 and you called. He bet small on the flop, $65 on the turn, and now shoves.",
    hero: { pos: "BTN", cards: "Ks Qd", stack: 300 },
    board: "Jh 8c 2s Qc 4d",
    filled: "Your exact cards and the river are filled in (the review says KQ and doesn't name the river).",
    potBefore: 270,
    villains: [
      { name: "Marcus", pos: "BB", style: "TAG", act: "Shoves $270", bet: 270,
        range: "AA,KK,QQ,JJ,88,AQs,AQo,AKs:0.5,AKo:0.3,A5s:0.5,A4s:0.5" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $270", "c"]],
    best: "fold", ok: [],
    why: "A re-raise before the flop and then bets on all three streets is almost never a bluff at $1/2. Your queens lose to every overpair, to AQ, and to sets; you only beat the few hands that would barrel off with nothing. The coach: \"I would make the fold a lot.\"",
    happened: "The player on stream called with one pair. The coach said he would fold most of the time."
  },
  {
    id: "q2-fiveway",
    source: "Lodge stream, coach review",
    title: "Top pair, no kicker, five ways",
    street: "flop",
    line: "You raised to $15 from the hijack with Q2 suited and four players called. Everyone checks to you; the button is still behind.",
    hero: { pos: "HJ", cards: "Qs 2s", stack: 285 },
    board: "Qc 4c 3h",
    filled: "The suits are filled in; the review gives Q-4-3 with two clubs.",
    potBefore: 75,
    villains: [
      { name: "Rosa", pos: "SB", style: "CALL", act: "Checks", range: "22-TT,A2s-AJs,A8o-AJo,K9s-KJs,QTs-QJs,JTs,T9s,98s,87s,76s,65s,54s,KTo-KJo,QTo-QJo:0.5,JTo" },
      { name: "Kenji", pos: "BB", style: "NIT", act: "Checks", range: "22-99,A9s-AJs,ATo-AJo,KTs-KJs,QJs:0.4,JTs,T9s,98s" },
      { name: "Theo", pos: "UTG+2", style: "LAG", act: "Checks", range: "22-99,A2s-ATs,KTs-KJs,QTs-QJs:0.3,JTs,T9s,98s,87s,76s,65s,ATo-AJo,KJo" },
      { name: "Leni", pos: "BTN", style: "CALL", act: "Still to act", range: "22-TT,A2s-AJs,A9o-AJo,K9s-KJs,QTs-QJs,JTs,T9s,98s,87s,76s,65s,54s,KTo-KJo,QTo-QJo,JTo" }
    ],
    options: [["check", "Check", "c"], ["small", "Bet $25", "h"], ["pot", "Bet $75", "p"]],
    best: "small", ok: ["check"],
    why: "Top pair is often best when four players check, but a weak kicker can't stand a big pot. The coach's play: bet small ($20-25) to charge the flush and straight draws and get called by worse queens and fours, then fold if a passive player raises.",
    happened: "The coach recommended a $20-25 bet and a fold to a raise from a passive player."
  },
  {
    id: "nuts-turn",
    source: "Lodge stream, coach review",
    title: "The nuts on the turn: how much?",
    street: "turn",
    line: "Rosa limped, you raised to $12 on the button and she called. You bet $12 on the flop and she called fast. The turn gives you the nut straight.",
    hero: { pos: "BTN", cards: "8h 7h", stack: 436 },
    board: "9s 6d 2c 5h",
    filled: "The cards are filled in; the review gives the pot, the stacks, and a turn that connects with her calling range.",
    potBefore: 50,
    villains: [
      { name: "Rosa", pos: "UTG", style: "CALL", act: "Checks",
        range: "A9s,K9s,Q9s,J9s,T9s,98s,97s,A9o,K9o,Q9o,J9o,T9o,96s,65s,76s,A6s,64s,54s,43s,A5s,A4s,A3s,74s,75s,66:0.3,55:0.3,T8s,QJs:0.3,KQo:0.3" }
    ],
    options: [["small", "Bet $25", "1"], ["half", "Bet $50", "2"], ["big", "Bet $100", "3"]],
    best: "big", ok: ["half"],
    why: "A fast call means one pair or a draw, and this turn hands her two pair, pair-plus-draw and better pairs. Live players don't fold those. The coach: bet about $100 into $50. Under-sizing the nuts was the leak he pointed out most often.",
    happened: "The player bet small; the coach said $100 would have been called."
  },
  {
    id: "finish-bluff",
    source: "Lodge stream, coach review",
    title: "Finish the bluff, or don't start it",
    street: "river",
    line: "You check-raised the turn from the big blind with a flush draw and a gutshot. The river misses everything. He called the turn and looks capped at a weak queen or a draw.",
    hero: { pos: "BB", cards: "9c 5c", stack: 583 },
    board: "Qh 8c 7c 2d Js",
    filled: "The flop and turn are filled in to fit the review (a queen-high board, a club draw, the J♠ river).",
    potBefore: 352,
    villains: [
      { name: "Jonah", pos: "CO", style: "TAG", act: "Called your turn raise",
        range: "Q2s-QTs,Q9o-QTo,A8s,98s,T8s,87s:0.5,65s,A6s:0.5" }
    ],
    options: [["check", "Check", "c"], ["b140", "Bet $140", "1"], ["b350", "Bet $350", "2"], ["shove", "All-in $583", "3"]],
    best: "shove", ok: ["b350"],
    why: "Your draws missed and you have no pair, so checking loses. If you bluff, the size has to make a weak queen fold. A $140 bet lets top pair call cheaply; all-in (or at least pot) asks it to risk its whole stack. Against a Station, give up: they call anything.",
    happened: "The player bet $140 and was called by Q2."
  },
  {
    id: "a6-small-river",
    source: "Lodge stream, coach review",
    title: "The small river bet that isn't a bluff",
    street: "river",
    line: "You led small on a nine-high flop with two diamonds and bet $60 on the turn; two players called. The river is a king and misses you. You check, and Olu bets $60 in position.",
    hero: { pos: "BB", cards: "Ad 6d", stack: 420 },
    board: "9d 7d 3c 5s Kh",
    filled: "The exact cards are filled in to fit the review.",
    potBefore: 260,
    villains: [
      { name: "Olu", pos: "CO", style: "CALL", act: "Bets $60", bet: 60,
        range: "K2s-KTs,K9o-KTo,A9s,A9o,T9s,J9s,Q9s,98s,K7s,87s:0.5,76s:0.5" },
      { name: "Hana", pos: "BTN", style: "NIT", act: "Still to act", range: "KJs-KQs,AKs,AKo,KQo,99:0.3" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $60", "c"], ["shove", "All-in $420", "r"]],
    best: "fold", ok: [],
    why: "A small in-position river bet from a calling station is thin value, usually a king or a nine, not a bluff. Ace-high beats none of that, so calling is the worst option. The coach: never call here; shove against players who can fold top pair, and just fold against players who never do. Olu never does.",
    happened: "The coach said not to call: jam against players who can fold top pair, fold against stations."
  },
  {
    id: "88-lead-call",
    source: "Lodge stream, coach review",
    title: "A lead and a call into the raiser",
    street: "flop",
    line: "You raised to $15 under the gun with 88 and four called. The small blind leads $40 and the big blind calls. Two players are still behind you.",
    hero: { pos: "UTG", cards: "8s 8c", stack: 285 },
    board: "Th 9h 6c",
    filled: "The board is filled in; the review describes a dynamic flop with a lead and a call.",
    potBefore: 75,
    villains: [
      { name: "Rosa", pos: "SB", style: "CALL", act: "Leads $40", bet: 40,
        range: "T9s,T9o,T6s,96s,TT,99,66,87s,87o,J8s,QJs,KTs,JTs,ATs,QTs,A2s:0.3,98s:0.6,J9s:0.5" },
      { name: "Kenji", pos: "BB", style: "LAG", act: "Calls $40", bet: 40,
        range: "JTs,QTs,KTs,ATs,J9s,98s,97s,87s,76s,QJs,KQs:0.4,A5s:0.4,Q9s,T8s,22-77:0.4" },
      { name: "Theo", pos: "CO", style: "TAG", act: "Still to act", range: "TT,99,66,JTs,QJs,KTs:0.5,87s" },
      { name: "Leni", pos: "BTN", style: "CALL", act: "Still to act", range: "JTs,T9s,98s,87s,QTs,KTs,ATs,J9s,76s" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $40", "c"], ["raise", "Raise to $150", "r"]],
    best: "fold", ok: [],
    why: "Two players are already putting money in on a board that hits their ranges, and two more can still wake up behind you. 88 is an underpair here with a gutshot. The coach: fold, and on this board as the raiser don't bet into four players either.",
    happened: "The coach said fold."
  },
  {
    id: "kj-river-check",
    source: "Lodge stream, coach review",
    title: "Rivered a pair; the field checks",
    street: "river",
    line: "Four-way pot. The flop and turn checked through. The river gives you a pair of kings and everyone checks to you.",
    hero: { pos: "BTN", cards: "Kc Jh", stack: 270 },
    board: "As 7d 4c Qh Kd",
    filled: "The exact cards are filled in to fit A-x-x-Q-K.",
    potBefore: 60,
    villains: [
      { name: "Priya", pos: "SB", style: "CALL", act: "Checks", range: "A2s-A9s,A2o-A9o,77:0.3,44:0.3,QTs,Q9s,K9s,KTs,JTs,T9s,98s,65s,22-66" },
      { name: "Sven", pos: "BB", style: "TAG", act: "Checks", range: "A2s-A9s,A8o-A9o,QTs,JTs,T9s,KTs,22-66,88-TT" },
      { name: "Bo", pos: "UTG+1", style: "NIT", act: "Checks", range: "ATs-AJs,ATo,88-TT,KTs,QJs" }
    ],
    options: [["check", "Check", "c"], ["half", "Bet $30", "h"], ["pot", "Bet $60", "p"]],
    best: "check", ok: [],
    why: "On an ace-high board, live players keep their weak aces and check them, so the checks don't mean nobody has an ace. A bet gets called by aces and folds out the hands you beat. Check and show down.",
    happened: "The coach said check and show down."
  },
  {
    id: "j9-turn",
    source: "Lodge stream, coach review",
    title: "Top pair, weak kicker, five-way turn",
    street: "turn",
    line: "You raised to $15 with J9 suited and four called. The flop checked through (the coach's play). On the turn, the big blind leads $40; two players are behind you.",
    hero: { pos: "LJ", cards: "Jd 9d", stack: 285 },
    board: "Jh Ts 6h 3c",
    filled: "The exact board is filled in to fit a jack-high draw-heavy flop.",
    potBefore: 75,
    villains: [
      { name: "Marcus", pos: "SB", style: "NIT", act: "Checks", range: "88-99,AJs:0.3,KQs,QJs:0.3,ATs,T9s" },
      { name: "Rosa", pos: "BB", style: "CALL", act: "Leads $40", bet: 40,
        range: "J2s-J8s,J7o-J8o,T6s,T9s,T8s,T7s,Q9s,K9s:0.5,98s,87s,A2s-A9s:0.4,K8s:0.3,KQo,Q9o,98o,63s,66:0.3,33:0.3,ATo,T9o,KTs:0.6" },
      { name: "Theo", pos: "CO", style: "LAG", act: "Still to act", range: "KQs,Q9s,98s,ATs,KTs,AJs:0.3,QTs:0.5" },
      { name: "Leni", pos: "BTN", style: "CALL", act: "Still to act", range: "T9s,T8s,Q9s,98s,87s,ATs,KTs,QTs,K9s" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $40", "c"], ["raise", "Raise to $140", "r"]],
    best: "call", ok: [],
    why: "A Station leading into a checked flop has tens, weaker jacks and draws more than monsters. Top pair is good enough to call at this price but not to raise: a raise only gets called by better hands and the big draws. The coach: check the flop, check-call the turn, and fold only to a very large river bet.",
    happened: "The coach recommended check-call on the turn."
  },
  {
    id: "kk-ace-flop",
    source: "Lodge stream, coach review",
    title: "Kings on an ace-high flop",
    street: "flop",
    line: "You raised to $15 from the cutoff with KK and four called. An ace flops and everyone checks to you; the button is behind.",
    hero: { pos: "CO", cards: "Ks Kd", stack: 285 },
    board: "Ad 8c 4s",
    filled: "The board is filled in to fit the coach's rule about ace-high flops.",
    potBefore: 75,
    villains: [
      { name: "Priya", pos: "SB", style: "CALL", act: "Checks", range: "A2s-AJs,A8o-AJo,88:0.3,44:0.3,98s,87s,76s,65s,22-77,99-TT,KQs,QJs,JTs" },
      { name: "Sven", pos: "BB", style: "TAG", act: "Checks", range: "A2s-AJs,ATo-AJo:0.6,22-TT,98s,76s,KQs,QJs" },
      { name: "Olu", pos: "UTG+2", style: "LAG", act: "Checks", range: "A2s-AJs,ATo:0.5,22-JJ,98s,87s,76s,KQs,KJs,QJs" },
      { name: "Leni", pos: "BTN", style: "CALL", act: "Still to act", range: "A2s-AJs,A7o-AJo,22-TT,98s,87s,76s,KQs,KJs,QJs,JTs" }
    ],
    options: [["check", "Check", "c"], ["small", "Bet $25", "h"], ["big", "Bet $55", "p"]],
    best: "check", ok: [],
    why: "Five-way at $1/2, players love any ace and won't fold it, and the checks don't cap them. Kings are now a bluff-catcher: a bet gets called by every ace and folds out the hands you beat. The coach: on ace-high flops with several players, check almost everything below AK.",
    happened: "The coach's rule for these flops: check almost everything below AK."
  },
  {
    id: "qq-small-turn",
    source: "Lodge stream, coach review",
    title: "A small turn bet into a crowd",
    street: "turn",
    line: "You raised to $15 on the button with QQ and four called. The flop checked through. On the turn the small blind bets $25 and the UTG player calls.",
    hero: { pos: "BTN", cards: "Qh Qs", stack: 285 },
    board: "Td 7c 3s 2h",
    filled: "The board is filled in; the review gives the $25-into-$75 turn bet as a weak pair or a draw.",
    potBefore: 75,
    villains: [
      { name: "Don", pos: "SB", style: "CALL", act: "Bets $25", bet: 25,
        range: "T2s-T9s,T8o-T9o,A7s,87s,97s,76s,98s,65s,54s,64s,A2s:0.5,A3s:0.5,22-66:0.5,88-99,JTo:0.6" },
      { name: "Bo", pos: "UTG", style: "LAG", act: "Calls $25", bet: 25,
        range: "ATs,KTs,QTs,JTs,T9s,98s,87s,65s,54s,88-99,A7s,77:0.2,A5s,A4s" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $25", "c"], ["raise", "Raise to $110", "r"]],
    best: "raise", ok: ["call"],
    why: "A small turn bet into a big field is a weak pair or a draw far more often than a monster: live players bet big with big hands. An overpair is ahead of both players, and calling lets every draw in cheaply. Raise and charge them.",
    happened: "The coach called these small multiway turn bets good targets for a raise."
  },
  {
    id: "aj-value-size",
    source: "Lodge streams (36 sessions)",
    title: "Value-bet size against a Station",
    street: "river",
    line: "You raised to $15 on the button and the big blind called. He called your flop and turn bets. The river is a blank and he checks.",
    hero: { pos: "BTN", cards: "As Jd", stack: 230 },
    board: "Ah Jc 6d 2s 9s",
    filled: "This spot is built from the stream counts rather than one hand.",
    potBefore: 120,
    villains: [
      { name: "Rosa", pos: "BB", style: "CALL", act: "Checks", range: "A2s-ATs,A2o-ATo,KJs,QJs,JTs,J9s,J8s,KJo,QJo,JTo,66:0.3,22:0.3,T8s:0.5,87s:0.5" }
    ],
    options: [["check", "Check", "c"], ["b40", "Bet $40", "1"], ["b85", "Bet $85", "2"], ["shove", "All-in $230", "3"]],
    best: "b85", ok: ["b40"],
    why: "In the streams, value bets up to about 70% of the pot got called 11 times in 14, but clear overbets were called once in 6. A Station calls a normal bet with any ace or jack; shoving asks for a call only from hands that beat you.",
    happened: "From 36 Lodge streams: bets up to about 70% pot were paid; overbets mostly folded out one pair."
  },
  {
    id: "ak-river-raise",
    source: "Lodge streams (36 sessions)",
    title: "When a tight player raises the river",
    street: "river",
    line: "You raised to $15 from the cutoff with AK and the big blind called. You bet the flop and he called; the turn checked through. On the river you bet $50 and he check-raises to $160.",
    hero: { pos: "CO", cards: "Ah Kc", stack: 260 },
    board: "Kh 9d 5c 7s 2h",
    filled: "This spot is built from the stream counts rather than one hand.",
    potBefore: 120,
    heroBet: 50,
    villains: [
      { name: "Kenji", pos: "BB", style: "NIT", act: "Raises to $160", bet: 160,
        range: "99,77,55,22,K9s,K7s,K5s,86s,97s,75s,K9o:0.5,AKs:0.2" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $110", "c"]],
    best: "fold", ok: [],
    why: "In the streams, river raises and big check-raises were read as the nuts and nearly always folded to, and every one shown down was a value hand. A tight player check-raising the river has two pair or better. Top pair, top kicker is a bluff-catcher with no bluffs to catch.",
    happened: "From 36 Lodge streams: river raises were almost always value."
  },
  {
    id: "kt-river-king",
    source: "Leigh Bets vlog, $1/3",
    title: "You bluffed twice, then hit top pair",
    street: "river",
    line: "UTG straddled. You raised to $20 from the cutoff with KT and only the straddler called. You bet $25 on the flop and $40 on the turn with king-high and got called both times. The river is a king and Olu checks.",
    hero: { pos: "CO", cards: "Kd Th", stack: 400 },
    board: "9h 6d 4c 5s Kc",
    filled: "The flop suits, your suits and your stack are filled in; the ranks, the turn, the river and the bets are from the vlog.",
    potBefore: 174,
    villains: [
      { name: "Olu", pos: "UTG", style: "CALL", act: "Checks",
        range: "A9s,K9s,Q9s,J9s,T9s,98s,A9o,K9o:0.7,Q9o:0.7,J9o:0.7,T9o,98o,A6s,K6s,76s,86s,65s,76o:0.7,65o:0.7,A4s,A5s,54s,77,88,TT,87s:0.5,AQo:0.2,AJo:0.2" }
    ],
    options: [["check", "Check", "c"], ["b50", "Bet $50", "1"], ["b100", "Bet $100", "2"], ["shove", "All-in $400", "3"]],
    best: "b100", ok: ["b50"],
    why: "He has only checked and called, so he usually has one pair, and your king just passed nearly all of them. A bet a little over half the pot gets called by nines and sixes. Checking gives up that money, and an all-in mostly gets called by hands that beat you. The player's rule: when someone plays passively, bet top pair for value.",
    happened: "He bet $100. The other player thought for about a minute, called, and mucked when he saw the king."
  },
  {
    id: "jt-bluff-raised",
    source: "Leigh Bets vlog, $1/3",
    title: "Your river bluff gets raised",
    street: "river",
    line: "You raised to $20 from the lojack with JT, the hijack re-raised to $65 and you called. The flop checked through. You bet $75 on the turn and he called. The river brings a third heart and pairs the deuce. You bet $100 and he raises to $370.",
    hero: { pos: "LJ", cards: "Jd Tc", stack: 1260 },
    board: "8h 7h 2c 4s 2h",
    filled: "Your suits, some of the flop suits and a $6 straddle are filled in; the ranks, the bets and the roughly $1,500 stacks are from the vlog.",
    potBefore: 290,
    heroBet: 100,
    villains: [
      { name: "Marcus", pos: "HJ", style: "TAG", act: "Raises to $370", bet: 370,
        range: "AA,KK,QQ,88,77:0.5,AKs:0.4,AQs:0.4,KQs:0.4,AKo:0.25,AQo:0.15" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $270", "c"], ["shove", "All-in $1,260", "r"]],
    best: "fold", ok: [],
    why: "You have jack-high, so a call loses even to his bluffs, and a re-raise puts another $1,260 at risk against flushes and full houses that won't fold. The $175 you already bet is gone. He re-raised before the flop, called the turn and raised a scary river: believe it. The player's rule: good poker is boring.",
    happened: "He thought the raise looked suspicious, but folded anyway. The other hand was never shown."
  },
  {
    id: "44-set-turn",
    source: "Huggie Poker vlog #25, $1/2",
    title: "You flopped a set: when do you raise?",
    street: "turn",
    line: "You limped 44 from the lojack, the cutoff raised to $15 and five of you saw the flop. It checked to the button, who bet $30; you just called and everyone else folded. You check the turn and he bets $70.",
    hero: { pos: "LJ", cards: "4h 4d", stack: 560 },
    board: "9d 4s 2h Jc",
    filled: "The flop suits, your suits, your stack and about $5 of limps and blinds are filled in; the ranks, the turn, the bets and his $518 stack are from the vlog.",
    potBefore: 140,
    villains: [
      { name: "Kenji", pos: "BTN", style: "TAG", act: "Bets $70", bet: 70,
        range: "99:0.8,22,J9s,AJs,KJs,QJs,JTs,AJo:0.7,KJo:0.7,QJo:0.5,A9s:0.6,TT:0.6,QTs:0.5,KTs:0.3,T8s:0.4" }
    ],
    options: [["fold", "Fold", "f"], ["call", "Call $70", "c"], ["raise", "Raise to $200", "r"]],
    best: "raise", ok: ["call"],
    why: "Calling the dry flop was fine, because few turn cards could hurt you. Now he has bet twice and can have a jack, a smaller set or a draw, so get the money in while he likes his hand. Only a bigger set (99, rarely JJ) beats you. With a set at this stack size, if he shoves, call.",
    happened: "He raised to $200, the button shoved for $518 and he called right away. The button had 22, and he won almost $1,200."
  }
];
