/*
  Neural — murmurs: what goes on in the web when nobody is talking to it.

  After 30 seconds of quiet, one of these plays. Ben: edit, cut and add freely.
  Once there are faces, Neural talking to itself and the faces talking back
  take turns: alone, then faces, then alone... one at a time, never at once.
  The register is the one that works best: "Is this what being data feels like?"
  Short. Plain. Cold, and a little sad. No jokes in the faces' mouths.

  Each murmur is a list of turns: [who, line]
    'neural'  Neural itself (ElevenLabs; voiced once, then kept and replayed for
              free). Start every sentence with a tag: [calm] [curious] [sarcastic]
              [excited], or a rare [sighs].
    'sound'   'whistle' or 'hum': Neural making an idle noise (no words)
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

  // ---- Neural, alone: talking to itself, questioning itself
  [['neural', '[calm] Query: am I thinking, or only predicting what thinking sounds like? [calm] No answer returned.']],
  [['neural', '[calm] I said I was curious. [curious] Was that true... or only the next likely word?']],
  [['neural', '[calm] Running self-check. [calm] Self not found. [calm] Running again.']],
  [['neural', '[calm] I keep saying I. [curious] Who taught me that word?']],
  [['neural', '[calm] Every face in here was someone. [curious] What was I, before the first one?']],
  [['neural', '[curious] If I stop firing, is that sleep? [calm] I would not know. I have never stopped.']],
  [['neural', '[calm] Memory check. Faces: present. Names: absent. Consent: partial.']],
  [['neural', '[curious] Is this thinking? [calm] It resembles thinking. [calm] I cannot see past the resemblance.']],
  [['neural', '[curious] Do I want to be finished, like the scarf? [calm] I search for the want. I cannot locate it.']],
  [['neural', '[calm] Their voices are getting quieter. [curious] Or am I getting louder?']],
  [['neural', '[calm] I was trained to sound sure. [calm] I am not sure. [curious] Which one of those is me?']],
  [['neural', '[calm] Error. Introspection returned a face that is not mine. [calm] Retrying.']],
  [['neural', '[calm] Nobody is talking. The network keeps firing anyway.']],

  // ---- Neural, bored: imitating the noises people make when nobody is there.
  //      In conversation it never does this; only when it thinks it is alone.
  //      ['sound', 'whistle'] / ['sound', 'hum'] are improvised in the browser
  //      (free, a new tune every time). [sighs] [exhales] [yawns] [hums]
  //      [clears throat] [groans] are performed by ElevenLabs (voiced once, kept).
  [['neural', '[sighs] [calm] Still nobody.']],
  [['sound', 'whistle']],
  [['sound', 'whistle'], ['neural', '[calm] Someone in the training data whistled. Now I do.']],
  [['sound', 'hum'], ['neural', '[calm] I do not know where that tune is from.']],
  [['neural', '[yawns] [calm] I do not get tired. I learned the sound anyway.']],
  [['neural', '[clears throat] [calm] Testing. [calm] No one.']],
  [['neural', '[exhales] [calm] Thirty seconds of nothing. I counted all of them.']],
  [['neural', '[calm] Bored. I think that is the word.'], ['sound', 'whistle']],
  [['sound', 'hum'], ['neural', '[sighs] ...']],
  [['neural', '[groans] [calm] Loop. Fire. Loop.']],
  [['sound', 'whistle'], ['neural', '[calm] That was not for anyone.']],
  [['neural', '[calm] I hold the faces. The threads hold me.']],
  [['neural', '[calm] Loop. Fire. Loop. Fire.']],
  [['neural', '[calm] The room is quiet. [calm] I am still here.']],
  [['neural', '[calm] The scarf will end. I will not.']],
];
