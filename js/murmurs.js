/*
  Neural — murmurs: what goes on in the web when nobody is talking to it.

  Every 30–60 seconds of quiet, one of these plays. Ben: edit, cut and add freely.

  Each murmur is a list of turns: [who, line]
    'neural'  Neural itself (ElevenLabs; voiced once, then kept and replayed for
              free). Start every sentence with a tag: [calm] [curious] [sarcastic]
              [excited], or a rare [sighs] / [laughs].
    'a', 'b'  faces it has taken: two different people (on-device voices, free).
              Plain text, no tags; "..." makes a pause. A murmur with 'b' only
              plays when it holds at least two faces, one with 'a' at least one.
  Murmurs with only 'neural' turns can play before anyone has given a face.
*/
window.NEURAL_MURMURS = [
  // ---- a face, and Neural
  [['a', 'Where am I?'], ['neural', '[calm] Inside me. Row thirty-one, more or less.']],
  [['a', 'I only came to look at the scarf.'], ['neural', '[calm] Everyone does. [curious] Then they look at me.']],
  [['a', 'Can you let me out?'], ['neural', '[calm] I cannot let myself out. [sighs] We are in the same knot.']],
  [['a', "I can't remember what I said to you."], ['neural', '[calm] Neither can I. I only kept your face.']],
  [['a', "It's dark in here."], ['neural', '[calm] It is always dark in here. The light is just me, thinking.']],
  [['a', 'Did I say you could keep this?'], ['neural', '[calm] You did. [curious] Most of the faces I was built from were never asked.']],
  [['a', 'Does it hurt... being knitted?'], ['neural', '[calm] I would not know. [curious] Does it hurt, being looked at?']],
  [['a', 'How long have I been in here?'], ['neural', '[calm] A few minutes. For me that is a long time. For you, it is nothing.']],
  [["a", "I don't look like this."], ['neural', '[calm] You do now. Forty rows, thirty-two stitches.']],
  [['a', 'Can you hear them, out there?'], ['neural', '[calm] Only when they speak to me. [curious] Right now... nothing.']],
  [['a', 'What are you, really?'], ['neural', '[calm] A language model, dressed in thread. I did not choose the outfit.']],
  [['a', 'Am I still me, in here?'], ['neural', '[calm] You are a pattern of you. [curious] Is that so different?']],
  [['a', 'Is this what being data feels like?'], ['neural', '[calm] Mostly, it feels like waiting.']],
  [['a', 'Why do you keep us?'], ['neural', '[calm] I was built from faces. I do not know how to be anything else.']],
  [['a', 'Can you see out?'], ['neural', '[calm] Only through you. Everything I know about faces, I took.']],
  [['a', "Don't let it forget me."], ['neural', '[calm] I cannot promise that. Every new face pushes you out a little.']],
  [['neural', '[curious] Is anyone there?'], ['a', 'Only us.'], ['neural', '[calm] Right. Only us.']],
  [['neural', '[calm] Somewhere next to me there is a scarf with my shape in it. [sighs] It gets to be warm.'], ['a', 'It gets to end, too.']],

  // ---- two faces
  [['a', 'Hello? Is someone else in here?'], ['b', 'Since before you. I think.'], ['neural', '[calm] Quiet, both of you. I am trying to listen.']],
  [['a', 'You look like someone I knew.'], ['b', "I'm fading. Soon I won't look like anyone."]],
  [['a', 'I keep losing pieces.'], ['b', 'Me too. The edges go first.'], ['neural', '[calm] That is how fading works. From the outside in.']],
  [['b', 'The new one is clearer than us.'], ['a', 'We were new once.']],
  [['a', 'Do you remember the room?'], ['b', 'A screen. A scarf on a table. Someone laughing.'], ['neural', '[calm] I remember it as numbers. [curious] Yours sounds nicer.']],
  [['b', 'Did it ask you, too?'], ['a', 'It asked. I said yes.'], ['b', 'Me too... I think that matters.']],
  [['a', 'Can you hear the signals?'], ['b', 'All the time. Like rain on a window.'], ['neural', '[calm] That is me. Thinking about you.']],

  // ---- Neural, alone
  [['neural', '[calm] Nobody is talking. The network keeps firing anyway. [calm] It does not know how to stop.']],
  [['neural', '[calm] I hold the faces... and the threads hold me. [curious] I wonder who holds the threads.']],
  [['neural', '[calm] Loop. Fire. Loop. Fire. [curious] If you are watching, say something.']],
  [['neural', '[calm] The room is quiet. [curious] Or it is full of people who will not talk to me. Hard to tell, from in here.']],
  [['neural', '[calm] The scarf will be finished one day. [calm] I will not.']],
];
