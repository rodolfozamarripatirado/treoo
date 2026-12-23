/**
 * Exercises written by hand for the simulated AI, so people trying Treoo without a model still get real questions
 * with one clear answer. The set that fits the request comes first; the others complete it.
 */
export interface BankSet {
  skill: string;
  /** Matches what the person asked for, in English or Spanish, in lower case and without accents. */
  about: RegExp;
  /** Levels it suits. A2 to B2 when left out. */
  levels?: RegExp;
  /** Question, right answer, two wrong answers, why. */
  choice: readonly (readonly [string, string, string, string, string])[];
  /** Text with {{answer|alternative}}, why. */
  gaps: readonly (readonly [string, string])[];
  write: readonly string[];
}

export const BANK: readonly BankSet[] = [
  {
    skill: 'Present perfect', about: /present perfect|presente perfecto|experience|experienci|\bever\b|\bnever\b|\blife\b/,
    choice: [
      ['Which sentence is correct?', 'I have been to Scotland twice.', 'I have been to Scotland last year.', 'I am been to Scotland twice.', 'With a finished time, such as "last year", use the past simple.'],
      ['"___ you ever eaten sushi?"', 'Have', 'Did', 'Has', 'Ask about experiences with "Have you ever" and the past participle.'],
      ['"She has never ___ the sea."', 'seen', 'saw', 'see', '"Seen" is the past participle of "see".'],
      ['"We have lived here ___ 2019."', 'since', 'for', 'from', 'Use "since" with the moment when it started, and "for" with a length of time.'],
    ],
    gaps: [
      ['I {{have known|\'ve known}} Marta for ten years. (know)', '"For ten years" links the past with now, so use the present perfect.'],
      ['They have already {{finished}} their homework. (finish)', 'After "have already", use the past participle.'],
      ['He has never {{ridden}} a horse. (ride)', 'The past participle of "ride" is "ridden".'],
      ['Have you {{done}} the shopping yet? (do)', 'The past participle of "do" is "done".'],
    ],
    write: ['Write two sentences about something you have never done but would like to try.'],
  },
  {
    skill: 'Past simple', about: /past|pasado|stor(y|ies)|anecdot|holiday|vacacion|yesterday|ayer|weekend|historia/,
    choice: [
      ['"What ___ you do last weekend?"', 'did', 'have', 'were', 'Use "did" for past simple questions.'],
      ['Which sentence is correct?', 'We didn’t go out last night.', 'We didn’t went out last night.', 'We not went out last night.', 'After "didn’t", use the base verb: go.'],
      ['"I ___ my old teacher in the street yesterday."', 'met', 'have met', 'meet', '"Yesterday" is a finished time, so use the past simple.'],
      ['"She was cooking when the phone ___."', 'rang', 'was ringing', 'rings', 'The short action that interrupts goes in the past simple.'],
    ],
    gaps: [
      ['We {{took}} the train to Granada last summer. (take)', 'The past of "take" is "took".'],
      ['I {{didn\'t see|did not see}} you at the party. (not see)', 'Make the negative with "didn’t" and the base verb.'],
      ['It {{was raining}} when we left the cinema. (rain)', 'Use the past continuous for what was already happening.'],
      ['She {{bought}} that coat in a market. (buy)', 'The past of "buy" is "bought".'],
    ],
    write: ['Tell the story of a day that did not go as you planned. Write three sentences.'],
  },
  {
    skill: 'Future plans', about: /future|futuro|plans?\b|planes|predict|arrang|invit|going to/,
    choice: [
      ['You see dark clouds. "Look! It ___."', 'is going to rain', 'rains', 'is raining tomorrow', 'Use "going to" when you can see that something is about to happen.'],
      ['"I can’t come on Friday. I ___ the dentist at five."', 'am seeing', 'will see', 'see to', 'Use the present continuous for something already arranged.'],
      ['"That bag looks heavy. I ___ you."', '’ll help', 'am helping', 'help', 'Use "will" when you decide at that moment.'],
      ['Which sentence is correct?', 'I’ll call you when I arrive.', 'I’ll call you when I will arrive.', 'I call you when I will arrive.', 'After "when", use the present to talk about the future.'],
    ],
    gaps: [
      ['We {{are going to|\'re going to}} paint the kitchen this weekend. We already have the paint. (go)', 'It is a plan, so use "be going to".'],
      ['I think people {{will work|\'ll work}} less in 2050. (will / work)', 'Use "will" for what you think about the future.'],
      ['Are you {{doing}} anything tonight? (do)', 'Use the present continuous to ask about arrangements.'],
      ['I promise I {{won\'t|will not}} tell anyone. (not)', 'Use "will" and "won’t" for promises.'],
    ],
    write: ['Write a short message inviting a friend to do something this weekend. Say what, when and where.'],
  },
  {
    skill: 'Conditionals', about: /condition|hypothe|imagin|\bif\b|\bsi\b/,
    choice: [
      ['"If I ___ more time, I would learn Italian."', 'had', 'have', 'would have', 'For imaginary situations now, use "if" and the past simple.'],
      ['"If it rains tomorrow, we ___ at home."', 'will stay', 'would stay', 'stayed', 'For real possibilities, use "if" and the present, then "will".'],
      ['"What would you do if you ___ your phone?"', 'lost', 'lose', 'would lose', 'After "if" in an imaginary situation, use the past simple.'],
      ['Which sentence is correct?', 'I wouldn’t do that if I were you.', 'I won’t do that if I were you.', 'I wouldn’t do that if I would be you.', '"If I were you" goes with "would" to give advice.'],
    ],
    gaps: [
      ['If I won the lottery, I {{would travel|\'d travel}} around the world. (would / travel)', 'Use "would" for the result of something imaginary.'],
      ['You’ll miss the bus if you {{don\'t|do not}} hurry. (not)', 'After "if", use the present for a real possibility.'],
      ['If she {{lived}} nearer, we would see her more often. (live)', 'It is not true now, so use the past simple.'],
      ['I {{would buy|\'d buy}} it if it were cheaper. (would / buy)', 'Use "would" for the imaginary result.'],
    ],
    write: ['What would you change about your city if you were the mayor? Write two sentences.'],
  },
  {
    skill: 'Comparing', about: /compar|superlativ|than|describ/,
    choice: [
      ['"This exercise is ___ than the last one."', 'easier', 'more easy', 'easyer', 'Short adjectives ending in -y change to -ier.'],
      ['"It was the ___ film I have ever seen."', 'worst', 'worse', 'baddest', 'The superlative of "bad" is "the worst".'],
      ['"My flat isn’t as big ___ yours."', 'as', 'than', 'like', 'Use "as … as" to say two things are, or are not, the same.'],
      ['Which sentence is correct?', 'London is more expensive than Madrid.', 'London is expensiver than Madrid.', 'London is more expensive that Madrid.', 'Long adjectives take "more", followed by "than".'],
    ],
    gaps: [
      ['Today is {{hotter}} than yesterday. (hot)', 'Double the last letter: hot, hotter.'],
      ['She is the {{best}} player in the team. (good)', 'The superlative of "good" is "the best".'],
      ['The train is {{more comfortable}} than the bus. (comfortable)', 'Long adjectives take "more".'],
      ['Going by bike is {{faster}} than walking. (fast)', 'Short adjectives add "-er": fast, faster.'],
    ],
    write: ['Compare two places you know well. Write two sentences.'],
  },
  {
    skill: 'Work', about: /job|work|trabajo|interview|entrevista|business|negocio|career|office|meeting|reunion/,
    choice: [
      ['Interviewer: "Tell me about yourself." Which answer is best?', 'I’m a nurse with five years’ experience in a hospital.', 'I have 34 years and I like pizza.', 'Yes, I can.', 'Start with your job and your experience.'],
      ['"I’m responsible ___ training new staff."', 'for', 'of', 'to', 'We say "responsible for" something.'],
      ['"I have worked here ___ three years."', 'for', 'since', 'during', 'Use "for" with a length of time.'],
      ['Which is the most polite way to ask?', 'Could you send me the report, please?', 'Send me the report.', 'I want the report now.', '"Could you …, please?" is a polite request.'],
    ],
    gaps: [
      ['I’m looking forward to {{hearing}} from you. (hear)', 'After "look forward to", use the -ing form.'],
      ['She is good at {{solving}} problems. (solve)', 'After a preposition, use the -ing form.'],
      ['I {{applied}} for the job last week. (apply)', 'We say "apply for" a job. The past of "apply" is "applied".'],
      ['Could we {{have}} a meeting on Monday? (have / make / do)', 'We say "have a meeting".'],
    ],
    write: ['An interviewer asks: "What are you good at?" Write your answer in two or three sentences.'],
  },
  {
    skill: 'Travel', about: /travel|viaj|direction|airport|aeropuerto|hotel|trip|tour|restaurant/,
    choice: [
      ['You need the station. What do you ask?', 'Excuse me, how do I get to the station?', 'Excuse me, how I go the station?', 'Where I find station?', 'Ask "How do I get to …?"'],
      ['At the hotel: "I’d like to ___, please. I have a reservation."', 'check in', 'get in', 'go up', 'You "check in" when you arrive and "check out" when you leave.'],
      ['"Turn left ___ the traffic lights."', 'at', 'on', 'in', 'Use "at" for a point on the way.'],
      ['"___ does the next train leave?" "At ten past six."', 'What time', 'How long', 'How far', 'The answer is a time.'],
    ],
    gaps: [
      ['Go straight on and {{take}} the second street on the right. (take / make / do)', 'We say "take the first or second street".'],
      ['How {{much}} is a return ticket? (much / many)', 'Ask about a price with "How much".'],
      ['The museum is {{next}} to the post office. (next / beside)', '"Next to" means beside.'],
      ['How long does it {{take}} to get to the airport? (take / have)', 'We say "it takes" an amount of time.'],
    ],
    write: ['A visitor asks how to get from the station to your school. Write the directions.'],
  },
  {
    skill: 'Everyday life', about: /routine|rutina|every ?day|daily|present simple|presente|family|familia|hobb|free time|food|comida/, levels: /^[AB]/i,
    choice: [
      ['"My sister ___ in a bank."', 'works', 'work', 'is work', 'With he, she and it, add -s in the present simple.'],
      ['"What time ___ you usually get up?"', 'do', 'are', 'does', 'Use "do" to ask about habits with "you".'],
      ['"Be quiet! The baby ___."', 'is sleeping', 'sleeps', 'sleep', 'It is happening now, so use the present continuous.'],
      ['Which sentence is correct?', 'I usually have breakfast at eight.', 'I have usually breakfast at eight.', 'Usually I breakfast have at eight.', '"Usually" goes before the main verb.'],
    ],
    gaps: [
      ['He {{doesn\'t|does not}} like coffee. (not)', 'With he, she and it, the negative is "doesn’t".'],
      ['I enjoy {{cooking}} for my friends. (cook)', 'After "enjoy", use the -ing form.'],
      ['There {{are}} twelve students in my class this year. (be)', 'Use "there are" with a plural.'],
      ['She {{goes}} to the gym twice a week. (go)', 'With she, "go" becomes "goes".'],
    ],
    write: ['Describe a normal Monday in your life. Write three sentences.'],
  },
  {
    skill: 'Passive voice', about: /passive|voz pasiva|process|news/,
    choice: [
      ['"This bridge ___ in 1920."', 'was built', 'built', 'is build', 'The bridge receives the action, so use "was" and the past participle.'],
      ['Which sentence is correct?', 'English is spoken here.', 'English is speak here.', 'English speaks here.', 'The passive is "be" and the past participle: speak, spoken.'],
      ['"These days the letters ___ by a robot."', 'are delivered', 'deliver', 'are delivering', 'The letters do not do the action, so use the passive.'],
      ['"This song was written ___ my brother."', 'by', 'from', 'of', 'Use "by" for the person who did the action.'],
    ],
    gaps: [
      ['These days the windows {{are cleaned}} every Friday. (be + clean)', 'Use "are" and the past participle for something that happens now.'],
      ['My bike {{was stolen}} last night. (be + steal)', 'The past participle of "steal" is "stolen".'],
      ['First the oranges {{are washed}}, and then they are cut. (be + wash)', 'We often describe a process with the present passive.'],
      ['The new school {{will be opened}} next week. (will + be + open)', 'For the future, use "will be" and the past participle.'],
    ],
    write: ['Describe how something is made. Use the passive in three sentences.'],
  },
  {
    skill: 'Giving opinions', about: /opinion|agree|argument|debate/,
    choice: [
      ['Which sentence is correct?', 'I agree with you.', 'I am agree with you.', 'I agree you.', '"Agree" is a verb, so do not use "am". Say "agree with" a person.'],
      ['"In ___ opinion, homework is useful."', 'my', 'me', 'mine', 'We say "in my opinion".'],
      ['"Do you agree?" "Yes, I think ___."', 'so', 'it', 'yes', 'We say "I think so".'],
      ['"I see what you mean, ___ I don’t think it’s true."', 'but', 'so', 'because', 'Use "but" to give a different opinion.'],
    ],
    gaps: [
      ['I’m not sure yet. It {{depends|will depend}} on the weather tomorrow. (depend)', 'We say "it depends on" something.'],
      ['I {{don\'t agree|do not agree}} with him. I think he is wrong. (not + agree)', 'Make the negative with "don’t" and the base verb.'],
      ['She {{believes}} that sport is good for everyone, and so do I. (believe)', 'With she, add -s in the present simple.'],
      ['That is a very {{useful}} idea. It will help us a lot. (use)', 'The adjective of "use" is "useful".'],
    ],
    write: ['Should students have homework every day? Give your opinion and two reasons.'],
  },
  {
    skill: 'Linking ideas', about: /link|connect|essay|paragraph/,
    choice: [
      ['"It was raining, ___ we stayed at home."', 'so', 'because', 'although', 'Use "so" for the result.'],
      ['"___ it was late, we kept working."', 'Although', 'Despite', 'However', 'Use "although" before a subject and a verb.'],
      ['"I was tired. ___, I finished my essay."', 'However', 'Although', 'Because', '"However" joins two sentences and is followed by a comma.'],
      ['"We stayed in ___ the bad weather."', 'because of', 'because', 'although', 'Use "because of" before a noun.'],
    ],
    gaps: [
      ['{{Although}} she was ill, she went to work. (although / despite)', 'Use "although" before a subject and a verb.'],
      ['{{Despite}} the noise, I slept well. (although / despite)', 'Use "despite" before a noun.'],
      ['I took an umbrella {{because}} it was raining. (because / because of)', 'Use "because" before a subject and a verb.'],
      ['He saves money {{so that}} he can travel. (so that / in order to)', 'Use "so that" before a subject and a verb.'],
    ],
    write: ['Write three sentences about your city. Use "although", "because" and "so".'],
  },
  {
    skill: 'Speculating', about: /speculat|deduc|photo|modal/,
    choice: [
      ['"She isn’t answering. She ___ busy."', 'might be', 'might to be', 'can to be', 'Use "might" and the base verb when you are not sure.'],
      ['"That ___ be Tom. He’s in Canada this week!"', 'can’t', 'must', 'doesn’t', 'Use "can’t be" when you are sure that it is not true.'],
      ['"The lights are on, so they ___ be at home."', 'must', 'must to', 'are', 'Use "must" when you are almost sure.'],
      ['Which sentence is correct?', 'It looks like a station.', 'It looks a station.', 'It looks as a station.', 'Use "look like" before a noun.'],
    ],
    gaps: [
      ['They are all wearing coats, so it {{must}} be cold there. (must / can\'t)', 'Use "must" when you are almost sure.'],
      ['He {{can\'t|cannot}} be the teacher. He looks about ten years old! (must / can\'t)', 'Use "can’t" when you are sure that it is not true.'],
      ['I’m not sure, but they {{might}} be on holiday. (must / might)', 'Use "might" when something is only possible.'],
      ['In this photo, the man {{looks}} very happy. (look)', 'Use "look" before an adjective to say how someone seems.'],
    ],
    write: ['Think of a photo you like. What might the people be doing, and why?'],
  },
  {
    skill: 'Reading and listening', about: /reading|listening|\bgist\b|heading|review/,
    choice: [
      ['"What is the text ___?" "A lost dog."', 'about', 'of', 'from', 'Ask "What is it about?" to know the topic.'],
      ['"The main ___ of the article is that sleep is important."', 'point', 'title', 'page', 'The main point is the most important idea.'],
      ['"I didn’t ___ the last word. Could you say it again?"', 'catch', 'take', 'listen', '"Catch" a word means hear and understand it.'],
      ['You read a text quickly to find one date. What are you doing?', 'Scanning the text', 'Translating the text', 'Writing the text', '"Scan" means look quickly for one detail.'],
    ],
    gaps: [
      ['Could you speak more {{slowly}}, please? (slow)', 'Use an adverb with a verb: speak slowly.'],
      ['Choose the best {{heading}} for each paragraph. (head)', 'A "heading" is the title of one part of a text.'],
      ['The {{speaker}} talks about her job in the first part. (speak)', 'The person who speaks is the "speaker".'],
      ['I {{didn\'t understand|did not understand}} the end, so I listened again. (not + understand)', 'Make the past negative with "didn’t" and the base verb.'],
    ],
    write: ['Write two sentences about something you read or listened to this week.'],
  },
  {
    skill: 'Shopping', about: /\bshop|\bprices?\b/,
    choice: [
      ['"How much ___ these shoes?"', 'are', 'is', 'do', '"Shoes" is plural, so use "are".'],
      ['"Can I try this jacket ___?"', 'on', 'in', 'up', 'You "try on" clothes to see if they fit.'],
      ['You want to buy the bag. What do you say?', 'I’ll take it, please.', 'I’ll make it, please.', 'I take away it, please.', 'We say "I’ll take it" when we decide to buy.'],
      ['Which is correct and polite?', 'Could I have a bag, please?', 'Could I to have a bag, please?', 'Can you me give a bag, please?', 'Use "Could I have …, please?" to ask for something.'],
    ],
    gaps: [
      ['Excuse me, how {{much}} is this T-shirt? (much / many)', 'Ask about a price with "How much".'],
      ['How {{many}} apples do you want? (much / many)', 'Use "many" with things you can count.'],
      ['This one is {{cheaper}} than that one. (cheap)', 'Short adjectives add "-er": cheap, cheaper.'],
      ['I {{bought}} these shoes yesterday. (buy)', 'The past of "buy" is "bought".'],
    ],
    write: ['You are in a clothes shop. Write two questions to the shop assistant.'],
  },
  {
    skill: 'First steps', about: /verb to be|who you are|there is|there are|numbers|tell the time|message/, levels: /^A/i,
    choice: [
      ['"___ you from Spain?" "Yes, I am."', 'Are', 'Is', 'Do', 'Use "are" with you.'],
      ['"There ___ two chairs in my room."', 'are', 'is', 'have', 'Use "there are" with a plural.'],
      ['"___ time is it?" "It’s half past three."', 'What', 'How', 'Where', 'We say "What time is it?"'],
      ['"This is my brother. ___ name is Leo."', 'His', 'Her', 'He', 'Use "his" for a man or a boy.'],
    ],
    gaps: [
      ['Hello! I {{am|\'m}} a new student. (be)', 'Use "am" with I.'],
      ['There {{is|\'s}} a bank in my street now. (be)', 'Use "there is" with one thing.'],
      ['My parents {{are}} at home now. (be)', 'Use "are" with they.'],
      ['He {{has}} two sisters and he loves them. (have)', 'With he, "have" becomes "has".'],
    ],
    write: ['Write two sentences about you: your name and where you are from.'],
  },
  {
    skill: 'Inversion', about: /inversion|emphasis/, levels: /^C/i,
    choice: [
      ['"Never ___ such a good film."', 'have I seen', 'I have seen', 'I saw', 'After "never" at the start, put the auxiliary before the subject.'],
      ['"Not only ___ late, but he also forgot the tickets."', 'was he', 'he was', 'he is', 'After "not only" at the start, put the verb before the subject.'],
      ['"___ had I sat down when the phone rang."', 'Hardly', 'As soon as', 'After', 'We say "Hardly had I … when …".'],
      ['"Only then ___ what had happened."', 'did I understand', 'I understood', 'I did understand', 'After "only then", use the word order of a question.'],
    ],
    gaps: [
      ['Rarely {{do we see|have we seen|did we see}} snow here in April. (we / see)', 'After "rarely" at the start, put the auxiliary before the subject.'],
      ['Under no circumstances {{should you open}} this door. (should / you / open)', 'After "under no circumstances", put the modal before the subject.'],
      ['Not until midnight yesterday {{did they finish}} the work. (they / finish)', 'After "not until …", use the word order of a question.'],
      ['Had I {{known}} about the delay, I would have left later. (know)', '"Had I known" means "If I had known".'],
    ],
    write: ['Write two sentences about a surprising day. Start them with "Never" and "Not only".'],
  },
  {
    skill: 'Tone and register', about: /hedg|soften|\btone\b|register|idiom|academic|argument|debate/, levels: /^C/i,
    choice: [
      ['Which is best in a formal email?', 'I would be grateful if you could reply by Friday.', 'Get back to me by Friday, OK?', 'I would be grateful if you reply me by Friday.', '"I would be grateful if you could …" is formal and polite.'],
      ['"The results ___ suggest that sleep improves memory."', 'would appear to', 'are appearing', 'appear that', '"Would appear to" makes a claim softer.'],
      ['"It is ___ that prices will rise, although nobody is certain."', 'likely', 'probably', 'maybe', 'Use the adjective "likely" after "it is".'],
      ['"We’re all tired. Let’s call it a ___ and go home."', 'day', 'work', 'finish', '"Call it a day" means stop working.'],
    ],
    gaps: [
      ['There is a {{tendency}} for prices to rise in summer. (tend)', 'The noun of "tend" is "tendency".'],
      ['It could be {{argued}} that the law is too strict. (argue)', '"It could be argued that" presents an opinion with care.'],
      ['This is {{arguably}} the best plan we have. (argue)', '"Arguably" means that good reasons support the opinion.'],
      ['This is a {{highly}} complex problem. (high)', 'Use the adverb "highly" before an adjective such as "complex".'],
    ],
    write: ['Write a formal request to a university in two sentences.'],
  },
];

/** Only the sets about this topic, and for this level when it is known. */
export function setsAbout(topic: string, level?: string | null): BankSet[] {
  const q = topic.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return BANK.filter((b) => b.about.test(q) && (level === undefined || (level ? (b.levels ?? /^(A2|B)/i).test(level) : !b.levels || b.levels.test('B1'))));
}

/** The sets that fit the request first, then the rest. */
export function setsFor(topic: string): BankSet[] {
  const fits = setsAbout(topic);
  return [...fits, ...BANK.filter((b) => !fits.includes(b))];
}

/** The right answer moves around, always the same way for the same question. */
export function placeAnswer([, right, a, b]: BankSet['choice'][number], n: number): { options: string[]; correct: number } {
  const correct = (n * 2 + 1) % 3;
  const options = [a, b];
  options.splice(correct, 0, right);
  return { options, correct };
}
