/**
 * The legal documents of Treoo, in English and Spanish. DRAFTS: a lawyer has to review them before real people sign.
 *
 * They describe what the code does. When the code changes what it stores, shows or sends out, change the text here
 * and give it a new `version`: everybody is then asked to sign that document again.
 *
 * `{{…}}` is filled in by lib/legal.ts with the details of the company or the school. A detail nobody has given yet
 * shows as a marked gap; none of them may be invented here.
 *
 * Body format: "## " heading, "- " list item, "**bold**", and a blank line between paragraphs.
 */
export type Lang = 'en' | 'es';
/** acknowledge = "I have read it"; agree = a contract; consent = a free choice, yes or no; info = nothing to sign. */
export type DocKind = 'acknowledge' | 'agree' | 'consent' | 'info';
export interface DocText { title: string; summary: string[]; body: string }
export interface LegalDoc { slug: string; kind: DocKind; version: string; en: DocText; es: DocText }

const V = '2026-12-23';

const privacyStudents: LegalDoc = {
  slug: 'privacy-students', kind: 'acknowledge', version: V,
  en: {
    title: 'Privacy notice for students and parents',
    summary: [
      'Your school decides what happens with your information. Treoo keeps it for the school.',
      'Treoo keeps your classes, attendance, answers, marks and progress. It does not sell them or show adverts.',
      'You can ask to see, correct or delete your information.',
    ],
    body: `## Who is responsible
Your school is the controller: it decides why and how your information is used. It is {{school}}, {{schoolAddress}}. For anything about your information, write to {{schoolEmail}}.

{{operator}} runs Treoo for the school, as its processor. It is also the controller for a few things of its own: keeping accounts safe and keeping proof of what was signed. Address: {{operatorAddress}}. Contact: {{operatorEmail}}.

## What Treoo keeps about you
- Your name, your email and your password. The password is stored scrambled, so nobody can read it.
- Your age group (under 13, 13 to 17, or 18 and over). Treoo does not ask for your date of birth.
- Your groups, your classes and whether you were present, late or absent.
- Your answers to tasks, practice and class games, with their marks, corrections and dates.
- Tests, estimated level, goals reached, vocabulary reviews, personal goals and catch-up plans.
- Notes your teacher writes about your learning. These notes do not appear in your app, but you can ask the school for them.
- Your opinion of a class, if you give one. Your teacher and the school do not see who wrote it, and the average only appears from three students. The database does keep the link to you, so that you can give one opinion per class and change it that day.
- What you signed, when, and the name you typed.
- The internet address (IP) of your connection, in the technical records of the server, to protect the service.

The information comes from you, from your school and from your teachers. Please do not write about your health, your religion or other private matters in your answers: Treoo does not need it.

## Your location
Treoo can use your phone's location to tell the school that you arrived. This only happens if you, or your parent if you are under 18, say yes in a separate document. Your position is sent once, compared with the school's and thrown away. Only "at school" and the time are kept. If you say no, you simply tell your teacher that you are there.

## Why it is used, and the legal reason
- To teach you, organise classes and follow your progress: the contract for your classes and the school's legitimate interest in teaching well.
- To write exercises and suggest corrections with artificial intelligence: the school's legitimate interest in giving you more practice and quicker help. The document "How Treoo uses artificial intelligence" explains it.
- To keep accounts safe and prove what was signed: legitimate interest.
- To confirm your arrival with your location: your consent, or your parent's.

You need an account to use Treoo. If you do not want one, talk to the school about another way to follow your classes.

## Who sees it
- Your teachers and the school's administrators.
- Your classmates see your name when the teacher makes pairs or groups. They do not see your marks.
- {{operator}}, only to run, repair and protect Treoo.
- The company that provides the server: Oracle Cloud, in {{hosting}}.
- OpenRouter, Inc. (United States) and the company that runs the artificial intelligence model. Before a text is sent, Treoo replaces the names of the people in your groups and any email, phone number or link it recognises.

Nobody uses your information for advertising, and it is not sold.

## Outside your country
Texts sent to the artificial intelligence go to the United States. OpenRouter's data processing agreement includes the standard contractual clauses and the UK Addendum for these transfers. You can ask for a copy at {{operatorEmail}}.

## How long it is kept
The school keeps your information while you study there and for {{retention}} after you leave. It is not deleted by itself: the school asks {{operator}} to delete it, and that is done by hand. Backup copies are kept for {{backups}}.

## Your rights
You can ask to see your information, get a copy, correct it, delete it, limit its use or move it to another service. **You can object to any use that is based on legitimate interest.** You can take back a consent at any time. No important decision about you is made by a machine alone.

Write to {{schoolEmail}}. The answer normally arrives within one month. Children can ask for themselves, or a parent can ask for them.

## If something is wrong
You can complain to the school at {{schoolEmail}}. It has to confirm within 30 days that it received your complaint, and then look into it and tell you the result. You can also complain to the Information Commission, the UK regulator that replaced the Information Commissioner's Office (ICO): ico.org.uk/make-a-complaint.

## Changes
If this notice changes in something important, Treoo shows it to you again.`,
  },
  es: {
    title: 'Aviso de privacidad para alumnos y familias',
    summary: [
      'Tu escuela decide qué se hace con tu información. Treoo la guarda por encargo de la escuela.',
      'Treoo guarda tus clases, asistencia, respuestas, notas y avances. No los vende ni muestra anuncios.',
      'Puedes pedir ver, corregir o borrar tu información.',
    ],
    body: `## Quién es responsable
Tu escuela es la responsable del tratamiento: decide para qué y cómo se usa tu información. Es {{school}}, {{schoolAddress}}. Para cualquier asunto sobre tu información, escribe a {{schoolEmail}}.

{{operator}} hace funcionar Treoo por encargo de la escuela, como encargado del tratamiento. También es responsable de unas pocas cosas propias: proteger las cuentas y conservar la prueba de lo que se firmó. Dirección: {{operatorAddress}}. Contacto: {{operatorEmail}}.

## Qué guarda Treoo sobre ti
- Tu nombre, tu correo y tu contraseña. La contraseña se guarda cifrada de forma que nadie puede leerla.
- Tu grupo de edad (menos de 13, de 13 a 17, o 18 o más). Treoo no pide tu fecha de nacimiento.
- Tus grupos, tus clases y si estuviste presente, llegaste tarde o faltaste.
- Tus respuestas en tareas, práctica y juegos de clase, con sus notas, correcciones y fechas.
- Exámenes, nivel estimado, objetivos alcanzados, repasos de vocabulario, metas personales y planes de puesta al día.
- Notas que tu profesor escribe sobre tu aprendizaje. No aparecen en tu aplicación, pero puedes pedirlas a la escuela.
- Tu opinión sobre una clase, si la das. Tu profesor y la escuela no ven quién la escribió, y la media solo aparece a partir de tres alumnos. La base de datos sí conserva la relación contigo, para que des una sola opinión por clase y puedas cambiarla ese día.
- Lo que firmaste, cuándo y el nombre que escribiste.
- La dirección de internet (IP) de tu conexión, en los registros técnicos del servidor, para proteger el servicio.

La información viene de ti, de tu escuela y de tus profesores. No escribas en tus respuestas sobre tu salud, tu religión u otros asuntos privados: Treoo no lo necesita.

## Tu ubicación
Treoo puede usar la ubicación de tu teléfono para avisar a la escuela de que llegaste. Solo ocurre si tú, o tu padre, madre o tutor si tienes menos de 18 años, dices que sí en un documento aparte. Tu posición se envía una vez, se compara con la de la escuela y se descarta. Solo se guarda "en la escuela" y la hora. Si dices que no, simplemente avisas a tu profesor de que estás allí.

## Para qué se usa y con qué base legal
- Para darte clase, organizar los grupos y seguir tus avances: el contrato de tus clases y el interés legítimo de la escuela en enseñar bien.
- Para escribir ejercicios y sugerir correcciones con inteligencia artificial: el interés legítimo de la escuela en darte más práctica y ayuda más rápida. Lo explica el documento "Cómo usa Treoo la inteligencia artificial".
- Para proteger las cuentas y probar lo que se firmó: interés legítimo.
- Para confirmar tu llegada con tu ubicación: tu consentimiento, o el de tu padre, madre o tutor.

Necesitas una cuenta para usar Treoo. Si no quieres tenerla, habla con la escuela sobre otra forma de seguir tus clases.

## Quién la ve
- Tus profesores y los administradores de la escuela.
- Tus compañeros ven tu nombre cuando el profesor forma parejas o grupos. No ven tus notas.
- {{operator}}, solo para hacer funcionar, reparar y proteger Treoo.
- La empresa que proporciona el servidor: Oracle Cloud, en {{hosting}}.
- OpenRouter, Inc. (Estados Unidos) y la empresa que ejecuta el modelo de inteligencia artificial. Antes de enviar un texto, Treoo sustituye los nombres de las personas de tus grupos y los correos, teléfonos y enlaces que reconoce.

Nadie usa tu información para publicidad y no se vende.

## Fuera de tu país
Los textos que se envían a la inteligencia artificial van a Estados Unidos. El acuerdo de tratamiento de datos de OpenRouter incluye las cláusulas contractuales tipo y el anexo del Reino Unido (UK Addendum) para estas transferencias. Puedes pedir una copia en {{operatorEmail}}.

## Cuánto tiempo se guarda
La escuela guarda tu información mientras estudias allí y durante {{retention}} después de que te vayas. No se borra sola: la escuela pide a {{operator}} que la borre, y se hace a mano. Las copias de seguridad se guardan {{backups}}.

## Tus derechos
Puedes pedir ver tu información, recibir una copia, corregirla, borrarla, limitar su uso o llevarla a otro servicio. **Puedes oponerte a cualquier uso basado en el interés legítimo.** Puedes retirar un consentimiento en cualquier momento. Ninguna decisión importante sobre ti la toma una máquina sola.

Escribe a {{schoolEmail}}. La respuesta suele llegar en un mes. Los menores pueden pedirlo por sí mismos, o puede hacerlo su padre, madre o tutor.

## Si algo va mal
Puedes reclamar a la escuela en {{schoolEmail}}. Tiene que confirmar en 30 días que recibió tu reclamación, estudiarla y decirte el resultado. También puedes reclamar ante la Information Commission, la autoridad del Reino Unido que sustituyó a la Information Commissioner's Office (ICO): ico.org.uk/make-a-complaint.

## Cambios
Si este aviso cambia en algo importante, Treoo te lo mostrará otra vez.`,
  },
};

const privacyChildren: LegalDoc = {
  slug: 'privacy-children', kind: 'acknowledge', version: V,
  en: {
    title: 'Your information in Treoo, in simple words',
    summary: [
      'Treoo helps your school teach you English.',
      'Your teachers can see your answers and your marks. Your classmates cannot.',
      'A computer helps to write exercises and to correct them. It can make mistakes.',
    ],
    body: `## What Treoo remembers
- Your name, your email and your age group.
- When you came to class.
- What you answered, your marks and what you are learning.
- What your teacher writes to help you.

## Who can see it
Your teachers and the people who run your school can see it. The people who look after Treoo can see it when they have to fix something. Your classmates see your name when you work in pairs, but not your marks.

## The computer that helps
Treoo uses artificial intelligence, or AI. It is a computer program, not a person. It writes exercises and says if a sentence is right. Sometimes it is wrong. If something looks strange, ask your teacher.

What you write is sent to that program without your name when Treoo recognises it. **Do not write secrets, your address, your phone number or things about your health.**

## Where you are
If your parent or guardian says yes, Treoo can check that you arrived at school. It looks once and does not remember the place. You can turn it off whenever you like in "Privacy and documents".

## What you can do
- You can ask what Treoo knows about you.
- You can ask to correct it or to delete it.
- You can say that you do not like something.

Tell your teacher, your parent or guardian, or write to {{schoolEmail}}. Nobody can be angry with you for asking.

You can also ask for help from the Information Commission, the people who protect information in the United Kingdom: ico.org.uk.

Your parent or guardian reads and signs a longer document. You can read it too.`,
  },
  es: {
    title: 'Tu información en Treoo, con palabras sencillas',
    summary: [
      'Treoo ayuda a tu escuela a enseñarte inglés.',
      'Tus profesores pueden ver tus respuestas y tus notas. Tus compañeros no.',
      'Un ordenador ayuda a escribir ejercicios y a corregirlos. Puede equivocarse.',
    ],
    body: `## Qué recuerda Treoo
- Tu nombre, tu correo y tu grupo de edad.
- Cuándo viniste a clase.
- Lo que respondiste, tus notas y lo que estás aprendiendo.
- Lo que escribe tu profesor para ayudarte.

## Quién puede verlo
Pueden verlo tus profesores y las personas que dirigen tu escuela. Las personas que cuidan Treoo pueden verlo cuando tienen que arreglar algo. Tus compañeros ven tu nombre cuando trabajan en parejas, pero no tus notas.

## El ordenador que ayuda
Treoo usa inteligencia artificial, o IA. Es un programa de ordenador, no una persona. Escribe ejercicios y dice si una frase está bien. A veces se equivoca. Si algo te parece raro, pregunta a tu profesor.

Lo que escribes se envía a ese programa sin tu nombre cuando Treoo lo reconoce. **No escribas secretos, tu dirección, tu teléfono ni cosas sobre tu salud.**

## Dónde estás
Si tu padre, madre o tutor dice que sí, Treoo puede comprobar que llegaste a la escuela. Mira una vez y no recuerda el lugar. Puedes apagarlo cuando quieras en "Privacy and documents".

## Qué puedes hacer
- Puedes preguntar qué sabe Treoo de ti.
- Puedes pedir que lo corrijan o que lo borren.
- Puedes decir que algo no te gusta.

Díselo a tu profesor o a tu padre, madre o tutor, o escribe a {{schoolEmail}}. Nadie puede enfadarse contigo por preguntar.

También puedes pedir ayuda a la Information Commission, que protege la información de las personas en el Reino Unido: ico.org.uk.

Tu padre, madre o tutor lee y firma un documento más largo. Tú también puedes leerlo.`,
  },
};

const privacyStaff: LegalDoc = {
  slug: 'privacy-staff', kind: 'acknowledge', version: V,
  en: {
    title: 'Privacy notice for teachers and staff',
    summary: [
      'Your school decides what happens with your information. Treoo keeps it for the school.',
      'It includes your classes, hours, pay, class evaluations and the opinions of students.',
      'You can ask to see, correct or object to it. No machine decides about your job.',
    ],
    body: `## Who is responsible
Your school is the controller: {{school}}, {{schoolAddress}}. Contact for privacy: {{schoolEmail}}.

{{operator}} runs Treoo for the school, as its processor, and is the controller for keeping accounts safe and keeping proof of what was signed. Address: {{operatorAddress}}. Contact: {{operatorEmail}}.

## What Treoo keeps about you
- Account: name, email and password. The password is stored scrambled, so nobody can read it.
- Profile, if the school fills it in: phone, start and end dates, English level, certificates, years of experience and notes.
- Work: classes, groups, lessons, materials you upload, attendance, hours, substitutions and other hours worked.
- Pay: rate, bonuses, deductions, monthly totals, and whether a month was approved and paid. Treoo does not work out taxes and does not hold your bank details.
- Evaluation: class observations with their scores, and students' opinions. An average of opinions appears from three students and without names.
- The progress of your groups. It is shown with its source and it is not presented as something you caused.
- If you applied for a job: name, contact details, experience, stage and notes from the process.
- What you signed, when, and the name you typed.
- The internet address (IP) of your connection, in the technical records of the server, to protect the service.

The information comes from you, from the school and, in the case of opinions, from students.

## Why it is used, and the legal reason
- To organise classes, count hours and pay you: your contract with the school.
- To keep pay records: the school's legal obligations.
- To evaluate teaching, support you and choose candidates: the school's legitimate interest in the quality of its classes.
- To prepare classes with artificial intelligence, keep accounts safe and prove what was signed: legitimate interest.

Treoo does not make decisions about your job or your pay by itself. A person approves each month and signs off each evaluation.

## Who sees it
- The school's administrators. Students and other teachers do not see your pay or your evaluations.
- Students see your name, your classes and what you publish or share with them.
- {{operator}}, only to run, repair and protect Treoo.
- Oracle Cloud, which provides the server, in {{hosting}}.
- OpenRouter, Inc. (United States) and the company that runs the artificial intelligence model receive the texts and photos you use with it. Treoo replaces the names it knows in most texts; **it cannot do so inside a photo**.

## Outside your country
What is sent to the artificial intelligence goes to the United States. OpenRouter's data processing agreement includes the standard contractual clauses and the UK Addendum. You can ask for a copy at {{operatorEmail}}.

## How long it is kept
The school keeps your information while you work there and for {{retention}} after you leave. Pay records may have to be kept for longer: in the United Kingdom, at least 3 years from the end of the tax year. These records are not deleted by themselves: the school asks {{operator}}, and it is done by hand. Backup copies are kept for {{backups}}.

## Your rights
You can ask to see your information, get a copy, correct it, delete it, limit its use or move it. **You can object to any use that is based on legitimate interest, including evaluations.** Write to {{schoolEmail}}. The answer normally arrives within one month.

## If something is wrong
You can complain to the school at {{schoolEmail}}. It has to confirm within 30 days that it received your complaint, and then look into it and tell you the result. You can also complain to the Information Commission, the UK regulator that replaced the Information Commissioner's Office (ICO): ico.org.uk/make-a-complaint.`,
  },
  es: {
    title: 'Aviso de privacidad para profesores y personal',
    summary: [
      'Tu escuela decide qué se hace con tu información. Treoo la guarda por encargo de la escuela.',
      'Incluye tus clases, horas, pago, evaluaciones de clase y opiniones de los alumnos.',
      'Puedes pedir verla, corregirla u oponerte. Ninguna máquina decide sobre tu trabajo.',
    ],
    body: `## Quién es responsable
Tu escuela es la responsable del tratamiento: {{school}}, {{schoolAddress}}. Contacto de privacidad: {{schoolEmail}}.

{{operator}} hace funcionar Treoo por encargo de la escuela, como encargado del tratamiento, y es responsable de proteger las cuentas y conservar la prueba de lo que se firmó. Dirección: {{operatorAddress}}. Contacto: {{operatorEmail}}.

## Qué guarda Treoo sobre ti
- Cuenta: nombre, correo y contraseña. La contraseña se guarda cifrada de forma que nadie puede leerla.
- Perfil, si la escuela lo rellena: teléfono, fechas de inicio y fin, nivel de inglés, certificados, años de experiencia y notas.
- Trabajo: clases, grupos, lecciones, materiales que subes, asistencia, horas, sustituciones y otras horas trabajadas.
- Pago: tarifa, extras, descuentos, totales del mes y si un mes se aprobó y se pagó. Treoo no calcula impuestos ni guarda tus datos bancarios.
- Evaluación: clases observadas con su puntuación y opiniones de los alumnos. La media de opiniones aparece a partir de tres alumnos y sin nombres.
- El avance de tus grupos. Se muestra con su origen y no se presenta como algo causado por ti.
- Si te presentaste a un puesto: nombre, contacto, experiencia, fase y notas del proceso.
- Lo que firmaste, cuándo y el nombre que escribiste.
- La dirección de internet (IP) de tu conexión, en los registros técnicos del servidor, para proteger el servicio.

La información viene de ti, de la escuela y, en el caso de las opiniones, de los alumnos.

## Para qué se usa y con qué base legal
- Para organizar clases, contar horas y pagarte: tu contrato con la escuela.
- Para conservar los registros de pago: las obligaciones legales de la escuela.
- Para evaluar la enseñanza, apoyarte y elegir candidatos: el interés legítimo de la escuela en la calidad de sus clases.
- Para preparar clases con inteligencia artificial, proteger las cuentas y probar lo que se firmó: interés legítimo.

Treoo no toma por sí solo decisiones sobre tu trabajo ni tu pago. Una persona aprueba cada mes y firma cada evaluación.

## Quién la ve
- Los administradores de la escuela. Los alumnos y los demás profesores no ven tu pago ni tus evaluaciones.
- Los alumnos ven tu nombre, tus clases y lo que publicas o compartes con ellos.
- {{operator}}, solo para hacer funcionar, reparar y proteger Treoo.
- Oracle Cloud, que proporciona el servidor, en {{hosting}}.
- OpenRouter, Inc. (Estados Unidos) y la empresa que ejecuta el modelo de inteligencia artificial reciben los textos y fotos que usas con ella. Treoo sustituye los nombres que conoce en la mayoría de los textos; **no puede hacerlo dentro de una foto**.

## Fuera de tu país
Lo que se envía a la inteligencia artificial va a Estados Unidos. El acuerdo de tratamiento de datos de OpenRouter incluye las cláusulas contractuales tipo y el anexo del Reino Unido (UK Addendum). Puedes pedir una copia en {{operatorEmail}}.

## Cuánto tiempo se guarda
La escuela guarda tu información mientras trabajas allí y durante {{retention}} después de que te vayas. Los registros de pago pueden tener que guardarse más tiempo: en el Reino Unido, al menos 3 años desde el final del año fiscal. Estos registros no se borran solos: la escuela lo pide a {{operator}} y se hace a mano. Las copias de seguridad se guardan {{backups}}.

## Tus derechos
Puedes pedir ver tu información, recibir una copia, corregirla, borrarla, limitar su uso o llevártela. **Puedes oponerte a cualquier uso basado en el interés legítimo, incluidas las evaluaciones.** Escribe a {{schoolEmail}}. La respuesta suele llegar en un mes.

## Si algo va mal
Puedes reclamar a la escuela en {{schoolEmail}}. Tiene que confirmar en 30 días que recibió tu reclamación, estudiarla y decirte el resultado. También puedes reclamar ante la Information Commission, la autoridad del Reino Unido que sustituyó a la Information Commissioner's Office (ICO): ico.org.uk/make-a-complaint.`,
  },
};

const terms: LegalDoc = {
  slug: 'terms', kind: 'agree', version: V,
  en: {
    title: 'Terms of use',
    summary: [
      'Use your own account and treat people with respect.',
      'Upload only material you have the right to use.',
      'Treoo helps with learning. Its levels and corrections are not official and can be wrong.',
    ],
    body: `## Who this is between
These terms are between you and {{operator}}, {{operatorAddress}}, registration number {{operatorNumber}}. Your classes, their price and your job, if you teach, are a matter between you and your school. If the student is under 18, a parent or guardian signs for them.

## Your account
The school opens your account. Keep your password to yourself, change the first one the school gives you, and tell the school if somebody else may have used your account.

## What you may do
You may use Treoo to teach, to learn or to run your school. You may not:
- use another person's account, or try to see information that is not yours;
- upload anything illegal, offensive or that harms somebody, above all a child;
- share photos or information about other people without a good reason and the right to do so;
- try to break Treoo, overload it or get round its limits;
- give a corrected exercise from Treoo as proof of an official level.

## Your material
What you write and upload stays yours, or belongs to whoever it belonged to before. You let Treoo store it, show it to the people you share it with and send it to the artificial intelligence when you use that function, only to give you the service.

Before you upload a book, a worksheet or a photo, check that you have the right to use it that way. If the owner complains, the material may be removed.

## Artificial intelligence
Some exercises, lesson plans and corrections are written by artificial intelligence and can contain mistakes. Teachers must check what they are going to use with students. Levels such as B1 are estimates, not certificates.

## Availability
Treoo may stop for repairs or because of a fault. Keep your own copy of anything you cannot afford to lose.

## Responsibility
Nothing here limits responsibility that the law does not let anybody limit, such as for death or injury caused by negligence or for fraud, nor your rights as a consumer. Treoo is not responsible for what your school decides about your classes, your marks or your job.

## Ending
You can stop using Treoo whenever you like: ask the school to close your account. An account that breaks these terms may be suspended. Except in urgent cases, you will be told why and you can answer.

## Changes and law
If these terms change in something important, Treoo asks you to sign the new version. They follow the law of {{law}}. If you are a consumer, you keep the protection of the law of the place where you live.

Questions: {{operatorEmail}}.`,
  },
  es: {
    title: 'Términos de uso',
    summary: [
      'Usa tu propia cuenta y trata a los demás con respeto.',
      'Sube solo material que tengas derecho a usar.',
      'Treoo ayuda a aprender. Sus niveles y correcciones no son oficiales y pueden fallar.',
    ],
    body: `## Entre quiénes es este acuerdo
Estos términos son entre tú y {{operator}}, {{operatorAddress}}, número de registro {{operatorNumber}}. Tus clases, su precio y tu trabajo, si das clase, son un asunto entre tú y tu escuela. Si el alumno tiene menos de 18 años, firma por él su padre, madre o tutor.

## Tu cuenta
La escuela abre tu cuenta. No compartas tu contraseña, cambia la primera que te dé la escuela y avísala si otra persona ha podido usar tu cuenta.

## Qué puedes hacer
Puedes usar Treoo para enseñar, aprender o dirigir tu escuela. No puedes:
- usar la cuenta de otra persona ni intentar ver información que no es tuya;
- subir nada ilegal, ofensivo o que haga daño a alguien, sobre todo a un menor;
- compartir fotos o información de otras personas sin un buen motivo y sin derecho a hacerlo;
- intentar romper Treoo, saturarlo o saltarte sus límites;
- presentar un ejercicio corregido en Treoo como prueba de un nivel oficial.

## Tu material
Lo que escribes y subes sigue siendo tuyo, o de quien ya lo era. Permites que Treoo lo guarde, lo muestre a las personas con quienes lo compartes y lo envíe a la inteligencia artificial cuando usas esa función, solo para darte el servicio.

Antes de subir un libro, una hoja de ejercicios o una foto, comprueba que tienes derecho a usarlo así. Si su dueño reclama, el material puede retirarse.

## Inteligencia artificial
Algunos ejercicios, planes de clase y correcciones los escribe una inteligencia artificial y pueden tener errores. El profesor debe revisar lo que va a usar con sus alumnos. Los niveles, como B1, son estimaciones y no certificados.

## Disponibilidad
Treoo puede pararse por reparaciones o por un fallo. Guarda tu propia copia de lo que no puedas permitirte perder.

## Responsabilidad
Nada de lo escrito aquí limita la responsabilidad que la ley no permite limitar, como la muerte o lesiones por negligencia o el fraude, ni tus derechos como consumidor. Treoo no responde de lo que tu escuela decida sobre tus clases, tus notas o tu trabajo.

## Final
Puedes dejar de usar Treoo cuando quieras: pide a la escuela que cierre tu cuenta. Una cuenta que incumpla estos términos puede suspenderse. Salvo en casos urgentes, te dirán el motivo y podrás responder.

## Cambios y ley aplicable
Si estos términos cambian en algo importante, Treoo te pedirá que firmes la versión nueva. Se rigen por la ley de {{law}}. Si eres consumidor, conservas la protección de la ley del lugar donde vives.

Preguntas: {{operatorEmail}}.`,
  },
};

const ai: LegalDoc = {
  slug: 'ai', kind: 'acknowledge', version: V,
  en: {
    title: 'How Treoo uses artificial intelligence',
    summary: [
      'A computer program, not a person, writes exercises and suggests corrections.',
      'It can be wrong. The teacher decides about tasks, tests and goals.',
      'Treoo hides the names it knows in most texts, but not inside photos.',
    ],
    body: `## What it does
- For students: it writes practice exercises, checks written answers and explains mistakes.
- For teachers: it reads the text in a photo of a worksheet, proposes lessons, vocabulary and exercises, turns what the teacher says after a class into notes, and suggests a mark and a comment for a task.

## What it does not do
It does not decide levels, tests, goals reached, attendance, places in a group, pay or jobs. A teacher sees and can change a suggested mark for a task before the student receives it.

In a student's own practice, the mark of a written answer does come straight from the artificial intelligence. It is for practising: the teacher can see it, but it is not a test.

## What is sent
Only what is needed for each request: the topic, the exercise, the answer, the text of the material or the photo. Before sending, Treoo replaces with marks such as "Person_1":
- the names of the people in your groups, in texts written by students and teachers;
- emails, phone numbers and links that it recognises.

This does not work every time. It does not recognise people who are not in Treoo, and it changes nothing inside a photo. In the text of a material it only hides contact details, not names. **Do not include private information, and cover the names before you take a photo of a student's work.**

## Who receives it
OpenRouter, Inc., in the United States, passes each request to a company that runs the model. At this moment Treoo uses a Claude model made by Anthropic. Treoo asks OpenRouter to use only companies that do not collect the texts for their own purposes. Some may keep them for a limited time to detect abuse, under their own rules.

## If you do not agree
Teachers can prepare classes, write exercises and correct without it. Students can do the tasks their teacher writes and not use practice; tell the school if you do not want your answers to tasks to be sent. You can also object, as the privacy notice explains.

If a correction looks wrong or unfair, tell your teacher: a person will look at it.`,
  },
  es: {
    title: 'Cómo usa Treoo la inteligencia artificial',
    summary: [
      'Un programa, no una persona, escribe ejercicios y sugiere correcciones.',
      'Puede equivocarse. El profesor decide sobre tareas, exámenes y objetivos.',
      'Treoo oculta los nombres que conoce en la mayoría de los textos, pero no dentro de las fotos.',
    ],
    body: `## Qué hace
- Para los alumnos: escribe ejercicios de práctica, revisa respuestas escritas y explica errores.
- Para los profesores: lee el texto de la foto de una hoja, propone lecciones, vocabulario y ejercicios, convierte en notas lo que el profesor cuenta después de una clase y sugiere una nota y un comentario para una tarea.

## Qué no hace
No decide niveles, exámenes, objetivos alcanzados, asistencia, plazas en un grupo, pagos ni empleos. El profesor ve y puede cambiar la nota sugerida de una tarea antes de que la reciba el alumno.

En la práctica propia del alumno, la nota de una respuesta escrita sí viene directamente de la inteligencia artificial. Sirve para practicar: el profesor puede verla, pero no es un examen.

## Qué se envía
Solo lo necesario para cada petición: el tema, el ejercicio, la respuesta, el texto del material o la foto. Antes de enviar, Treoo sustituye por marcas como "Person_1":
- los nombres de las personas de tus grupos, en textos escritos por alumnos y profesores;
- los correos, teléfonos y enlaces que reconoce.

No funciona siempre. No reconoce a personas que no están en Treoo y no cambia nada dentro de una foto. En el texto de un material solo oculta los datos de contacto, no los nombres. **No incluyas información privada y tapa los nombres antes de fotografiar el trabajo de un alumno.**

## Quién lo recibe
OpenRouter, Inc., en Estados Unidos, pasa cada petición a una empresa que ejecuta el modelo. En este momento Treoo usa un modelo Claude, creado por Anthropic. Treoo pide a OpenRouter que use solo empresas que no recopilen los textos para sus propios fines. Algunas pueden guardarlos un tiempo limitado para detectar abusos, según sus propias reglas.

## Si no estás de acuerdo
Los profesores pueden preparar clases, escribir ejercicios y corregir sin ella. Los alumnos pueden hacer las tareas que escribe su profesor y no usar la práctica; avisa a la escuela si no quieres que se envíen tus respuestas a las tareas. También puedes oponerte, como explica el aviso de privacidad.

Si una corrección parece equivocada o injusta, díselo a tu profesor: la revisará una persona.`,
  },
};

const location: LegalDoc = {
  slug: 'location', kind: 'consent', version: V,
  en: {
    title: 'Use of location to confirm arrival',
    summary: [
      'Treoo can check once, when you arrive, that the phone is at the school.',
      'It never saves where you are, only "at school" and the time.',
      'You can say no. Nothing changes: you tell your teacher that you are there.',
    ],
    body: `## What you are asked
If you say yes, Treoo may read the phone's location when the student checks in for a class. This is possible from 15 minutes before the class until it ends.

## What happens with the location
The phone sends its position to the Treoo server. The server compares it with the position of the school and throws it away. If the phone is at the school, Treoo keeps "at school" and the time. If it is somewhere else, it keeps nothing.

If the phone already allows Treoo to use the location, the check is made when the student opens Treoo before a class, without another question. Treoo does not follow the phone and does nothing while it is closed.

The teacher always confirms attendance. The phone only makes a suggestion.

## It is your choice
Saying no has no consequences for classes, marks or price. The student taps "Tell my teacher I'm here".

## Changing your mind
You can turn it off at any time in "Privacy and documents", in one step. A student under 18 can turn it off alone. Only the parent or guardian can turn it on again. You can also block the location in the phone's settings. What was recorded before stays in the class record.

The school is responsible for this use: {{school}}, {{schoolEmail}}.`,
  },
  es: {
    title: 'Uso de la ubicación para confirmar la llegada',
    summary: [
      'Treoo puede comprobar una vez, al llegar, que el teléfono está en la escuela.',
      'Nunca guarda dónde estás, solo "en la escuela" y la hora.',
      'Puedes decir que no. No cambia nada: avisas a tu profesor de que estás allí.',
    ],
    body: `## Qué se te pide
Si dices que sí, Treoo podrá leer la ubicación del teléfono cuando el alumno registre su llegada a una clase. Es posible desde 15 minutos antes de la clase hasta que termina.

## Qué pasa con la ubicación
El teléfono envía su posición al servidor de Treoo. El servidor la compara con la posición de la escuela y la descarta. Si el teléfono está en la escuela, Treoo guarda "en la escuela" y la hora. Si está en otro sitio, no guarda nada.

Si el teléfono ya permite a Treoo usar la ubicación, la comprobación se hace cuando el alumno abre Treoo antes de una clase, sin otra pregunta. Treoo no sigue el teléfono y no hace nada mientras está cerrado.

El profesor siempre confirma la asistencia. El teléfono solo hace una sugerencia.

## Tú decides
Decir que no, no tiene consecuencias en las clases, las notas ni el precio. El alumno toca "Tell my teacher I'm here".

## Si cambias de opinión
Puedes desactivarlo en cualquier momento en "Privacy and documents", en un paso. Un alumno menor de 18 años puede desactivarlo solo. Solo su padre, madre o tutor puede volver a activarlo. También puedes bloquear la ubicación en los ajustes del teléfono. Lo registrado antes queda en el registro de la clase.

La escuela es responsable de este uso: {{school}}, {{schoolEmail}}.`,
  },
};

const schoolAgreement: LegalDoc = {
  slug: 'school-agreement', kind: 'agree', version: V,
  en: {
    title: 'Service agreement with the school',
    summary: [
      'It sets out what Treoo gives the school and what the school must do.',
      'The school keeps its data and can ask for it back.',
      'Sign it only if you may sign for the school.',
    ],
    body: `## Parties
{{operator}}, {{operatorAddress}}, registration number {{operatorNumber}} ("Treoo"), and {{school}}, {{schoolAddress}} ("the school"). The person who signs declares that they may sign for the school.

## The service
Treoo gives the school access to its application to organise classes, teach, follow progress, run attendance and prepare the monthly pay of teachers. Pay is a calculation to help the school: it does not include taxes and does not replace a payroll service or professional advice.

## Price and length
Price, billing and length: {{price}}.

## What the school does
- Opens and closes the accounts of its people, and gives administrator access only to those who need it.
- Gives its students, parents, teachers and candidates the information the law requires, and uses the data in Treoo only when it has a legal reason.
- Checks who is under 18 and sends the signing link to their parent or guardian, at a contact it has already checked.
- Makes sure it has the right to use the material its teachers upload.
- Checks hours and pay before it approves them.
- Does not make important decisions about a person based only on a figure from Treoo.

## What Treoo does
- Looks after the service with reasonable care and protects the data as the data processing agreement says.
- Tells the school in advance about planned changes that affect it in an important way.
- Does not use the school's data to advertise, to sell it or to train artificial intelligence models.

## Data and material
The school's data stays the school's. Treoo's application, name and design stay Treoo's. While the agreement lasts, the school can ask for a copy of its data. The administrators can download some lists by themselves; the rest is prepared by hand.

## Artificial intelligence
What the artificial intelligence proposes may be wrong. The school and its teachers check it before they use it with students.

## Responsibility
Neither party limits responsibility that the law does not allow to limit. For everything else, the limit is {{liability}}. This limit needs legal advice before it is agreed.

## Ending
Either party may end the agreement with {{notice}} notice. If one party breaks it seriously and does not put it right within 30 days of being told, the other may end it at once. When it ends, the data is returned and deleted as the data processing agreement says.

## Law
The law of {{law}} applies, and its courts decide. The data processing agreement is part of this agreement and comes first in anything about personal data.`,
  },
  es: {
    title: 'Contrato de servicio con la escuela',
    summary: [
      'Dice qué da Treoo a la escuela y qué debe hacer la escuela.',
      'La escuela conserva sus datos y puede pedir que se los devuelvan.',
      'Fírmalo solo si puedes firmar en nombre de la escuela.',
    ],
    body: `## Partes
{{operator}}, {{operatorAddress}}, número de registro {{operatorNumber}} ("Treoo"), y {{school}}, {{schoolAddress}} ("la escuela"). Quien firma declara que puede firmar en nombre de la escuela.

## El servicio
Treoo da a la escuela acceso a su aplicación para organizar clases, enseñar, seguir los avances, llevar la asistencia y preparar el pago mensual de los profesores. El pago es un cálculo para ayudar a la escuela: no incluye impuestos y no sustituye a una gestoría ni al asesoramiento profesional.

## Precio y duración
Precio, facturación y duración: {{price}}.

## Qué hace la escuela
- Abre y cierra las cuentas de su gente y da acceso de administrador solo a quien lo necesita.
- Da a sus alumnos, familias, profesores y candidatos la información que exige la ley, y usa los datos en Treoo solo cuando tiene una base legal.
- Comprueba quién tiene menos de 18 años y envía el enlace de firma a su padre, madre o tutor, a un contacto que ya haya comprobado.
- Se asegura de tener derecho a usar el material que suben sus profesores.
- Revisa las horas y el pago antes de aprobarlos.
- No toma decisiones importantes sobre una persona basándose solo en una cifra de Treoo.

## Qué hace Treoo
- Cuida el servicio con diligencia razonable y protege los datos como dice el acuerdo de tratamiento de datos.
- Avisa con antelación a la escuela de los cambios previstos que le afecten de forma importante.
- No usa los datos de la escuela para publicidad, para venderlos ni para entrenar modelos de inteligencia artificial.

## Datos y material
Los datos de la escuela siguen siendo de la escuela. La aplicación, el nombre y el diseño de Treoo siguen siendo de Treoo. Mientras dure el contrato, la escuela puede pedir una copia de sus datos. Los administradores pueden descargar algunas listas por sí mismos; el resto se prepara a mano.

## Inteligencia artificial
Lo que propone la inteligencia artificial puede estar equivocado. La escuela y sus profesores lo revisan antes de usarlo con alumnos.

## Responsabilidad
Ninguna parte limita la responsabilidad que la ley no permite limitar. Para lo demás, el límite es {{liability}}. Este límite necesita asesoramiento legal antes de acordarse.

## Final
Cualquiera de las partes puede terminar el contrato avisando con {{notice}}. Si una parte lo incumple gravemente y no lo corrige en 30 días desde el aviso, la otra puede terminarlo de inmediato. Al terminar, los datos se devuelven y se borran como dice el acuerdo de tratamiento de datos.

## Ley aplicable
Se aplica la ley de {{law}} y deciden sus tribunales. El acuerdo de tratamiento de datos forma parte de este contrato y tiene prioridad en todo lo relativo a datos personales.`,
  },
};

const dpa: LegalDoc = {
  slug: 'dpa', kind: 'agree', version: V,
  en: {
    title: 'Data processing agreement',
    summary: [
      'The school decides about the data. Treoo only follows its instructions.',
      'It lists what data there is, who helps to process it and how it is protected.',
      'The law requires this agreement (Article 28 of the UK GDPR).',
    ],
    body: `## 1. Roles
{{school}} is the controller and {{operator}} is the processor. Treoo is a separate controller only for the security of accounts and the proof of signatures. Both follow the UK GDPR and the Data Protection Act 2018, and any other data protection law that applies to the school.

## 2. The processing
- **Subject and purpose:** to provide the Treoo application to the school.
- **Length:** as long as the service agreement lasts, and until the data is returned or deleted.
- **Nature:** to collect, store, organise, show, calculate, send to the artificial intelligence on request, and delete.
- **People:** students, including children; parents or guardians who sign; teachers, administrators and job candidates.
- **Data:** identity and contact; age group; groups, attendance and arrival; answers, marks, tests, goals and notes about learning; opinions about classes; materials and photos; teachers' profile, hours, pay and evaluations; candidates' details; signatures.
- **Location:** used for an instant to confirm arrival and not stored.
- **Special categories:** the service does not ask for them. The school tells its people not to include them.

## 3. Instructions
Treoo processes the data only on the school's documented instructions, also for transfers to other countries. This agreement and the use of the application's functions are those instructions. If the law obliges Treoo to do something else, it tells the school first unless the law forbids it. Treoo says so at once if it believes an instruction breaks the law.

## 4. Confidentiality
Only people who need the data to run Treoo and who are bound to confidentiality have access to it.

## 5. Security
Treoo takes measures suited to the risk. Today these are:
- passwords stored with Argon2id, and sessions that end after 12 hours;
- access by role, with the data of each school kept apart in every request;
- limits on sign-in attempts and checks on uploaded files;
- names and contact details replaced before most texts go to the artificial intelligence;
- an encrypted connection (HTTPS) between the person's device and the published service;
- a copy of the database before each update.

Treoo may improve these measures, but not lower the protection.

## 6. Other companies
The school gives general authorisation for these sub-processors:
- **Oracle**, server hosting, in {{hosting}};
- **OpenRouter, Inc.**, United States, which passes requests to the artificial intelligence, and the model providers it uses.

Treoo tells the school at least 30 days before it adds or replaces one, so that the school can object. If there is no reasonable solution, the school may end the service. Treoo asks each of them for equivalent data protection and answers to the school for what they do.

## 7. Transfers
Requests to the artificial intelligence are processed in the United States, under the standard contractual clauses with the UK Addendum in OpenRouter's data processing agreement. Treoo makes no other transfer without a protection that the law accepts.

## 8. Helping the school
Treoo helps the school to answer people who use their rights, to assess risks, to consult the regulator and to protect the data. If a request or a complaint reaches Treoo, it passes it to the school without undue delay. Copies and deletions are prepared by hand, on written request to {{operatorEmail}}.

## 9. Data breaches
If Treoo learns of a breach that affects the school's data, it tells the school without undue delay at {{schoolEmail}}, with what it knows: what happened, whose data it affects, the likely results and what is being done. The school decides whether to inform the regulator, for which the law gives up to 72 hours, and the people affected.

## 10. End
When the service ends, the school chooses whether its data is returned or deleted. Treoo then deletes what is left, unless the law requires it to be kept. Backup copies are deleted within {{backups}}.

## 11. Checks
Treoo gives the school the information it needs to show that this agreement is followed, and allows and helps with audits by the school or somebody it appoints, with reasonable notice.

## 12. Order
In anything about personal data, this agreement comes before the service agreement. The law of {{law}} applies.`,
  },
  es: {
    title: 'Acuerdo de tratamiento de datos',
    summary: [
      'La escuela decide sobre los datos. Treoo solo sigue sus instrucciones.',
      'Enumera qué datos hay, quién ayuda a tratarlos y cómo se protegen.',
      'La ley exige este acuerdo (artículo 28 del UK GDPR).',
    ],
    body: `## 1. Papeles
{{school}} es la responsable del tratamiento y {{operator}} es el encargado. Treoo es responsable aparte solo de la seguridad de las cuentas y de la prueba de las firmas. Ambos cumplen el UK GDPR y la Data Protection Act 2018, y cualquier otra ley de protección de datos que se aplique a la escuela.

## 2. El tratamiento
- **Objeto y finalidad:** dar a la escuela la aplicación Treoo.
- **Duración:** lo que dure el contrato de servicio y hasta que los datos se devuelvan o se borren.
- **Naturaleza:** recoger, guardar, organizar, mostrar, calcular, enviar a la inteligencia artificial cuando se pide y borrar.
- **Personas:** alumnos, incluidos menores; padres, madres o tutores que firman; profesores, administradores y candidatos.
- **Datos:** identidad y contacto; grupo de edad; grupos, asistencia y llegada; respuestas, notas, exámenes, objetivos y notas sobre el aprendizaje; opiniones sobre clases; materiales y fotos; perfil, horas, pago y evaluaciones de los profesores; datos de candidatos; firmas.
- **Ubicación:** se usa un instante para confirmar la llegada y no se guarda.
- **Categorías especiales:** el servicio no las pide. La escuela avisa a su gente de que no las incluya.

## 3. Instrucciones
Treoo trata los datos solo según las instrucciones documentadas de la escuela, también para transferencias a otros países. Este acuerdo y el uso de las funciones de la aplicación son esas instrucciones. Si la ley obliga a Treoo a hacer otra cosa, avisa antes a la escuela salvo que la ley lo prohíba. Treoo avisa enseguida si cree que una instrucción incumple la ley.

## 4. Confidencialidad
Solo acceden a los datos las personas que los necesitan para hacer funcionar Treoo y que están obligadas a la confidencialidad.

## 5. Seguridad
Treoo toma medidas adecuadas al riesgo. Hoy son:
- contraseñas guardadas con Argon2id y sesiones que terminan a las 12 horas;
- acceso según el papel de cada persona, con los datos de cada escuela separados en cada petición;
- límites de intentos al entrar y comprobaciones de los archivos subidos;
- nombres y datos de contacto sustituidos antes de enviar la mayoría de los textos a la inteligencia artificial;
- conexión cifrada (HTTPS) entre el dispositivo de la persona y el servicio publicado;
- una copia de la base de datos antes de cada actualización.

Treoo puede mejorar estas medidas, pero no bajar la protección.

## 6. Otras empresas
La escuela autoriza de forma general a estos subencargados:
- **Oracle**, alojamiento del servidor, en {{hosting}};
- **OpenRouter, Inc.**, Estados Unidos, que pasa las peticiones a la inteligencia artificial, y los proveedores de modelos que utiliza.

Treoo avisa a la escuela al menos 30 días antes de añadir o sustituir a uno, para que pueda oponerse. Si no hay una solución razonable, la escuela puede terminar el servicio. Treoo exige a cada uno una protección de datos equivalente y responde ante la escuela de lo que hagan.

## 7. Transferencias
Las peticiones a la inteligencia artificial se tratan en Estados Unidos, con las cláusulas contractuales tipo y el anexo del Reino Unido (UK Addendum) del acuerdo de tratamiento de datos de OpenRouter. Treoo no hace otras transferencias sin una protección que la ley acepte.

## 8. Ayuda a la escuela
Treoo ayuda a la escuela a responder a quienes usan sus derechos, a evaluar riesgos, a consultar a la autoridad y a proteger los datos. Si una petición o reclamación llega a Treoo, la pasa a la escuela sin demora indebida. Las copias y los borrados se preparan a mano, con una petición escrita a {{operatorEmail}}.

## 9. Brechas de seguridad
Si Treoo conoce una brecha que afecta a los datos de la escuela, la avisa sin demora indebida en {{schoolEmail}} con lo que sepa: qué pasó, a quién afecta, las consecuencias probables y qué se está haciendo. La escuela decide si informa a la autoridad, para lo que la ley da hasta 72 horas, y a las personas afectadas.

## 10. Final
Al terminar el servicio, la escuela elige si sus datos se devuelven o se borran. Después Treoo borra lo que quede, salvo que la ley obligue a guardarlo. Las copias de seguridad se borran en {{backups}}.

## 11. Comprobaciones
Treoo da a la escuela la información necesaria para demostrar que este acuerdo se cumple, y permite y facilita auditorías de la escuela o de quien ella designe, con un aviso razonable.

## 12. Orden
En todo lo relativo a datos personales, este acuerdo tiene prioridad sobre el contrato de servicio. Se aplica la ley de {{law}}.`,
  },
};

const cookies: LegalDoc = {
  slug: 'cookies', kind: 'info', version: V,
  en: {
    title: 'Cookies and storage on your device',
    summary: [
      'Treoo uses one cookie, to keep you signed in.',
      'There are no advertising or analytics cookies.',
      'As they are only the necessary ones, there is nothing to accept.',
    ],
    body: `## The cookie
**treoo_sid** keeps you signed in. It lasts up to 12 hours, and it stops working when you sign out. Other websites and the page itself cannot read it. Without it you cannot use your account.

## Small notes on your device
Treoo also leaves a few notes in your browser, which stay on your device:
- the step of the class the teacher is at (it is ignored after 6 hours);
- the last class whose opinion you preferred not to give;
- until you close the tab: the last group used, a lesson you have not saved yet, the language of these documents and whether you put off checking in.

They only serve to do what you asked for on that screen. They are not used to follow you.

## Why there is no cookie banner
UK law does not require permission for storage that is strictly necessary for a service you asked for. Treoo uses no other kind. If that changes, it will ask you first.

## How to delete them
Sign out and delete the site data in your browser settings. Questions: {{operatorEmail}}.`,
  },
  es: {
    title: 'Cookies y almacenamiento en tu dispositivo',
    summary: [
      'Treoo usa una cookie, para mantener tu sesión abierta.',
      'No hay cookies de publicidad ni de análisis.',
      'Como solo hay las necesarias, no tienes que aceptar nada.',
    ],
    body: `## La cookie
**treoo_sid** mantiene tu sesión abierta. Dura hasta 12 horas y deja de servir cuando cierras la sesión. Ni otras webs ni la propia página pueden leerla. Sin ella no puedes usar tu cuenta.

## Pequeñas notas en tu dispositivo
Treoo también deja unas pocas notas en tu navegador, que se quedan en tu dispositivo:
- el paso de la clase en el que está el profesor (se ignora pasadas 6 horas);
- la última clase sobre la que preferiste no opinar;
- hasta que cierras la pestaña: el último grupo usado, una lección aún sin guardar, el idioma de estos documentos y si aplazaste el registro de llegada.

Solo sirven para hacer lo que pediste en esa pantalla. No se usan para seguirte.

## Por qué no hay aviso de cookies
La ley del Reino Unido no exige permiso para el almacenamiento estrictamente necesario en un servicio que has pedido. Treoo no usa ningún otro. Si eso cambia, te preguntará antes.

## Cómo borrarlas
Cierra la sesión y borra los datos del sitio en los ajustes del navegador. Preguntas: {{operatorEmail}}.`,
  },
};

const retention: LegalDoc = {
  slug: 'retention', kind: 'info', version: V,
  en: {
    title: 'How long information is kept, and how to delete it',
    summary: [
      'The school decides how long it keeps its records.',
      'Treoo does not delete old records by itself: somebody has to ask.',
      'You can ask for your information to be deleted.',
    ],
    body: `## Periods
- **Students' records:** while they study at the school and {{retention}} after they leave.
- **Teachers' records:** while they work at the school and {{retention}} after they leave. Pay records, for as long as the law requires: in the United Kingdom, at least 3 years from the end of the tax year.
- **Job candidates:** the school asks for those it does not hire to be deleted when it no longer needs them.
- **Signatures and the text signed:** while the account exists and as long as a claim about them is possible.
- **Sessions:** they stop working after 12 hours, or when you sign out. What is left of them is deleted by itself 30 days after they expire.
- **Invitations to a school:** deleted by themselves 30 days after they expire.
- **Count of how much the artificial intelligence is used, with the internet address:** deleted by itself after about 30 days.
- **Technical log of the server, with internet addresses:** the oldest part is replaced when the log reaches a fixed size, not after a number of days.
- **Location:** it is not kept.
- **Backup copies:** {{backups}}.

## What happens when somebody leaves
When a school removes a person, they can no longer get in. Their history stays, so that the school can bring them back and keep its records. **Removing a person is not the same as deleting their information.**

## How to ask for deletion
Write to {{schoolEmail}}. The school checks who is asking and whether the law requires anything to be kept, and passes the request to {{operator}}. The deletion is done by hand. The normal period to answer is one month.

If the school no longer uses Treoo, write to {{operatorEmail}}.`,
  },
  es: {
    title: 'Cuánto tiempo se guarda la información y cómo borrarla',
    summary: [
      'La escuela decide cuánto tiempo guarda sus registros.',
      'Treoo no borra registros antiguos por sí solo: alguien tiene que pedirlo.',
      'Puedes pedir que se borre tu información.',
    ],
    body: `## Plazos
- **Registros de alumnos:** mientras estudian en la escuela y {{retention}} después de irse.
- **Registros de profesores:** mientras trabajan en la escuela y {{retention}} después de irse. Los de pago, el tiempo que exija la ley: en el Reino Unido, al menos 3 años desde el final del año fiscal.
- **Candidatos:** la escuela pide que se borre a quienes no contrata cuando ya no los necesita.
- **Firmas y texto firmado:** mientras exista la cuenta y mientras sea posible una reclamación sobre ellos.
- **Sesiones:** dejan de servir a las 12 horas o al cerrar la sesión. Lo que queda de ellas se borra solo 30 días después de caducar.
- **Invitaciones a una escuela:** se borran solas 30 días después de caducar.
- **Conteo del uso de la inteligencia artificial, con la dirección de internet:** se borra solo al cabo de unos 30 días.
- **Registro técnico del servidor, con direcciones de internet:** lo más antiguo se sustituye cuando el registro llega a un tamaño fijo, no pasado un número de días.
- **Ubicación:** no se guarda.
- **Copias de seguridad:** {{backups}}.

## Qué pasa cuando alguien se va
Cuando una escuela quita a una persona, esa persona ya no puede entrar. Su historial se queda, para que la escuela pueda recuperarla y conservar sus registros. **Quitar a una persona no es lo mismo que borrar su información.**

## Cómo pedir el borrado
Escribe a {{schoolEmail}}. La escuela comprueba quién lo pide y si la ley obliga a guardar algo, y pasa la petición a {{operator}}. El borrado se hace a mano. El plazo normal de respuesta es de un mes.

Si la escuela ya no usa Treoo, escribe a {{operatorEmail}}.`,
  },
};

const trial: LegalDoc = {
  slug: 'trial', kind: 'info', version: V,
  en: {
    title: 'Trying Treoo without an account',
    summary: [
      'You get a practice school where everybody is made up.',
      'You do not need to give your real name or sign anything.',
      'Do not write or upload real information about anybody.',
    ],
    body: `## What is kept
Your practice school, the name you type if you want to give one, what you write or upload in it, and one cookie that keeps it open for up to 12 hours. While it runs, the server also notes the internet address (IP) of each connection, to protect the service and limit how many practice schools are opened.

## Artificial intelligence
What you write in practice, or ask Treoo to prepare, may be sent to OpenRouter, Inc. in the United States and to the company that runs the model. "How Treoo uses artificial intelligence" explains it.

## Location
If the practice school has a place set and you tap "I'm here", your phone asks for permission. The position is compared once and thrown away.

## How long
Nobody can go back into a practice school after its session ends. Its content is not deleted by itself. If you want it deleted, or you wrote something real by mistake, write to {{operatorEmail}} with the day and the time you tried it.

## Who is responsible
{{operator}}, {{operatorAddress}}. It uses this information because it has a legitimate interest in letting people try Treoo and learning how to improve it. You have the rights described in the privacy notice, and you can complain to the Information Commission: ico.org.uk/make-a-complaint.

If you are under 18, try it with an adult.`,
  },
  es: {
    title: 'Probar Treoo sin cuenta',
    summary: [
      'Recibes una escuela de práctica donde todas las personas son inventadas.',
      'No hace falta que des tu nombre real ni que firmes nada.',
      'No escribas ni subas información real de nadie.',
    ],
    body: `## Qué se guarda
Tu escuela de práctica, el nombre que escribas si quieres dar uno, lo que escribas o subas en ella y una cookie que la mantiene abierta hasta 12 horas. Mientras funciona, el servidor también anota la dirección de internet (IP) de cada conexión, para proteger el servicio y limitar cuántas escuelas de práctica se abren.

## Inteligencia artificial
Lo que escribas en la práctica, o lo que pidas a Treoo que prepare, puede enviarse a OpenRouter, Inc. en Estados Unidos y a la empresa que ejecuta el modelo. Lo explica "Cómo usa Treoo la inteligencia artificial".

## Ubicación
Si la escuela de práctica tiene un lugar fijado y tocas "I'm here", tu teléfono te pide permiso. La posición se compara una vez y se descarta.

## Cuánto tiempo
Nadie puede volver a entrar en una escuela de práctica cuando termina su sesión. Su contenido no se borra solo. Si quieres que se borre, o escribiste algo real por error, escribe a {{operatorEmail}} con el día y la hora en que la probaste.

## Quién es responsable
{{operator}}, {{operatorAddress}}. Usa esta información por su interés legítimo en que la gente pruebe Treoo y en aprender a mejorarlo. Tienes los derechos que describe el aviso de privacidad y puedes reclamar ante la Information Commission: ico.org.uk/make-a-complaint.

Si tienes menos de 18 años, pruébalo con una persona adulta.`,
  },
};

export const DOCUMENTS: readonly LegalDoc[] = [privacyStudents, privacyChildren, privacyStaff, terms, ai, location, schoolAgreement, dpa, cookies, retention, trial];
export const documentBySlug = (slug: string) => DOCUMENTS.find((d) => d.slug === slug);
