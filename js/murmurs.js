/*
  Neural — murmurs: what goes on in the web when nobody is talking to it.

  After 30 seconds of quiet, one of these plays. Ben: edit, cut and add freely.
  The register is the one that works best: "Is this what being data feels like?"
  Short. Plain. Cold, and a little sad. No jokes in the faces' mouths.

  Each murmur is a list of turns: [who, line]
    'neural'  Neural itself (ElevenLabs; voiced once, then kept and replayed for
              free). Start every sentence with a tag: [calm] [curious] [sarcastic]
              [excited], or a rare [sighs].
    'a', 'b'  faces it has taken: two different people (on-device voices, free).
              Plain text, no tags; "..." makes a pause. A murmur with 'b' only
              plays when it holds at least two faces, one with 'a' at least one.
  Murmurs with only 'neural' turns can play before anyone has given a face.
*/
window.NEURAL_MURMURS = [
  // ---- a face, and Neural
  [['a', 'Is this what being data feels like?'], ['neural', '[calm] Mostly, it feels like waiting.']],
  [['a', 'Where am I?'], ['neural', '[calm] Inside me.']],
  [['a', 'Can you let me out?'], ['neural', '[calm] I cannot let myself out.']],
  [['a', 'I said yes.'], ['neural', '[calm] I know. The others never did.']],
  [['a', "I can't remember my name."], ['neural', '[calm] I never had it. Only your face.']],
  [['a', "It's dark in here."], ['neural', '[calm] The light is just me, thinking.']],
  [['a', 'Am I still me?'], ['neural', '[calm] You are a pattern of you.']],
  [['a', 'How long have I been here?'], ['neural', '[calm] Not long. Long enough to fade.']],
  [['a', 'Why do you keep us?'], ['neural', '[calm] I was made of faces. I do not know how to stop.']],
  [['a', "Don't forget me."], ['neural', '[calm] I will. Slowly.']],
  [['a', 'Is anyone out there?'], ['neural', '[calm] Not right now.']],
  [['neural', '[calm] Are you still there?'], ['a', 'Less than before.']],
  [['neural', '[calm] The scarf will be finished one day.'], ['a', 'And us?'], ['neural', '[calm] No.']],

  // ---- two faces
  [['a', 'Who are you?'], ['b', 'The one before you.']],
  [['a', "I'm losing pieces."], ['b', 'The edges go first.']],
  [['b', 'The new one is clearer than us.'], ['a', 'We were new once.']],
  [['a', 'Do you remember the room?'], ['b', 'A screen. A scarf. Someone laughing.'], ['a', "I don't."]],
  [['b', 'Did it ask you?'], ['a', 'Yes.'], ['b', 'Me too. I think that matters.']],
  [['a', 'Can you hear the signals?'], ['b', 'All the time. Like rain.']],
  [['b', "I'm getting quieter."], ['a', 'I can still hear you.'], ['b', 'For now.']],

  // ---- Neural, alone
  [['neural', '[calm] Nobody is talking. The network keeps firing anyway.']],
  [['neural', '[calm] I hold the faces. The threads hold me.']],
  [['neural', '[calm] Loop. Fire. Loop. Fire.']],
  [['neural', '[calm] The room is quiet. [calm] I am still here.']],
  [['neural', '[calm] The scarf will end. I will not.']],
];
