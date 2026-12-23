/**
 * Exercises written by hand for the simulated AI, so people trying Treoo without a model still get real questions
 * with one clear answer. The set that fits the request comes first; the others complete it.
 */
export interface BankSet {
  skill: string;
  /** Matches what the person asked for, in English or Spanish, in lower case and without accents. */
  about: RegExp;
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
    skill: 'Everyday life', about: /routine|rutina|every ?day|daily|present simple|presente|family|familia|hobb|free time|food|comida/,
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
];

/** Only the sets about this topic. */
export function setsAbout(topic: string): BankSet[] {
  const q = topic.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return BANK.filter((b) => b.about.test(q));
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
