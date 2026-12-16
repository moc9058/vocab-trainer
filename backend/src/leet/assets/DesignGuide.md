# Bilingual practice exam design guide

*Edition 3 · December 2026*

Use **ExamWriter.md** as the writer's instructions and this guide plus **QuestionProfiles.json** as references. Retire earlier versions to avoid conflicting rules. When implementing the workflow, load role instructions separately. Reviewers should receive only the material specified in chapter 5.

| Category | Core decision | Unit | Profile positions |
|---|---|---|---:|
| RC · Reading Comprehension / 언어이해 | What does this text mean, how do its parts work together and what can the reader infer? | One passage or pair and its questions | 141 |
| LR · Logical Reasoning / 추리논증 | What follows from these facts, which assumption matters, or what changes the strength of the conclusion? | One self-contained reasoning problem | 130 |

**Choose the skill first.** A question about a scientist's use of an experiment to qualify an earlier claim belongs to RC. A question about which observation discriminates between two hypotheses belongs to LR. Both can use the very same subject matter. Decide by what the reader must do to earn credit.

Language determines how a problem reads. Format determines how it is presented. LSAT and LEET remain useful templates for passage length, ordering, time and combinations. Sharing a skill label does not imply equal difficulty or interchangeable scores.

1. Evidence, assumed knowledge and the answer standard
2. Input settings, profiles and form assembly
3. Reading Comprehension / 언어이해
4. Logical Reasoning / 추리논증
5. Generation and verification workflow
6. Production checklist and calibration
7. Worked examples and answer audit

Optional writing tasks and sources appear at the end.

## 1. Evidence and assumed knowledge

Assume a broadly educated bachelor's-level reader from any major. This is a practice design assumption. Keep the passage focused on what the reader needs to learn about this particular situation. Use familiar concepts without interrupting the prose to teach them.

| Reader can generally supply | Writer must supply when relevant | Example of an invalid shortcut |
|---|---|---|
| Basic physical concepts such as mass, volume and density | Measurements, unusual measurement conventions and conditions that affect the result | Expecting recall of the density of a named substance |
| Ratios, percentages, averages and graph reading | Denominator, population, period, units, labels and any special weighting | Assuming total output rose because output per worker rose |
| Ordinary vocabulary and familiarity with public institutions | Applicable fictional rules, legal tests, priority and exceptions | Assuming the law of a particular jurisdiction |
| Elementary logical and causal reasoning | What was compared, what changed, and which controls or mechanisms are part of this study | Inferring that two samples were randomized merely because they were compared |
| Familiarity with argument, narrative and point of view | The author's words, the views attributed to others, and any historical facts the task needs | Answering from a writer's reputation or a remembered historical event |

**Boundary test.** Would a reader from another major reasonably know the concept? Would a competent reader still need the passage to select the answer? If both answers are yes, use the concept naturally. If the first answer is uncertain and a different interpretation would affect the result, supply one clarifying sentence. If the second is no, change the item so it depends on actual evidence in the passage.

### Worked boundary case

> Sample P has a mass of 120 g and occupies 60 cm³. Sample Q has a mass of 150 g and occupies 100 cm³. A technician records the measurements under the same conditions.

- **DIRECT** — What mass is recorded for Q? The second sentence gives 150 g.
- **INFERENCE** — Which sample is denser? P. From the first two sentences, P has 120/60 = 2.0 g/cm³ and Q has 150/100 = 1.5 g/cm³. The reader can supply the familiar density relationship. A plausible wrong answer selects Q because it is heavier.
- **Insufficient evidence** — Which sample has a density closer to that of the laboratory's reference liquid? The liquid's density is missing. Giving a reference value of 1.4 g/cm³ makes Q uniquely closer.
- **Insufficient dependence on the passage** — Asking for the formula for density alone tests recall. Replace it with the comparison above.

A question that requires comparing the two numbers goes beyond retrieving a single recorded value. Label that comparison INFERENCE. Apply the same distinction to Korean questions.

### Two acceptable ways to justify an answer

Assign exactly one support label per item in the answer key.

- **DIRECT** — the requested proposition is stated or faithfully paraphrased with the same speaker, group, time, scope, degree of certainty and conditions. Identify the exact sentence, rule or table entry.
- **INFERENCE** — the requested answer follows from identified textual premises using logic and any relevant general knowledge within the baseline above. Cite each necessary claim and explain the connecting relationship briefly. For purpose, tone and other best-answer judgments, identify the textual cues and why the closest rival fits less well. A possibility compatible with the text is insufficient. If the stem requires certainty, reject the key if any consistent counterexample exists.

Treat the stem as the task and the choices as candidate answers. Never require an unstated case-specific fact. When a profile calls for an analogy, new observation, case, objection or “if true” question, place the relevant hypothetical or alternatives in the passage as a labeled case, proposed finding, or comparison before asking the question. Keep hypotheses distinct from established facts. If that would spoil the task, substitute an inference question about the same relationship. For LEET, a case, rule, table or evidentiary <보기> is part of the supplied source. A list of ㄱ, ㄴ, ㄷ judgments is a set of claims to test, never evidence. For writing prompts, provide all required source material and permit different defended conclusions.

Draft the expected answer before the alternatives. Complete an editor-only record for each question.

| Field | Required content |
|---|---|
| Item and target | ID, task, whose claim, scope, positive or negative selection |
| Source | Paragraph and sentence IDs such as A2.S3, table cell or numbered rule, with a faithful paraphrase |
| Support | DIRECT or INFERENCE, expected answer, textual reason and any basic concept used |
| Verification | Closest rival, exact defect, verdict on each other option, and any missing premise |
| Release | PASS only if the source is sufficient and exactly one answer best meets the specified standard |

For an EXCEPT or “not mentioned” item, justify why the selected option is the exception. Classify it as INFERENCE and check the full relevant text. Cite support for the other four options and document the precise omission or mismatch. An author's silence does not imply disagreement. For combination items prove each judgment against the source, then map the verdicts to the unique option. If the source is insufficient, revise or replace the item. Never use the answer explanation to supply a missing case fact or a required specialist rule.

## 2. Input settings, profiles and form assembly

Choose one category for a unit. A complete objective form combines units from both. Keep the following controls independent.

| Control | Values and behavior |
|---|---|
| category | RC or LR. The bilingual names are aliases. |
| format | LSAT or LEET. Controls layout, labels, grouping, timing and default task mix. |
| language | en or ko. Changes prose and idiom. Keep logical scope, roles, negation and numerical relationships fixed when adapting a task. |
| profile | An optional source pattern under categories[category].profiles. Resolve its ID before generating. |
| mode | one_item, one_set, section or full_exam. An item within a reading still needs its source. |
| set, skill, topic, difficulty | Optional controls. Use the same underlying skill when changing language or format. |
| output | student_and_key or student_only. Request a separate editor report when needed. |

### Profiles by shared category

| Category | LSAT patterns | LEET patterns |
|---|---|---|
| RC | `LSAT_2022_04_RC`, `LSAT_2023_01_RC`, `LSAT_2025_04_RC` · 27 each | `LEET_2026_U`, `LEET_2027_U` · 30 each |
| LR | `LSAT_2025_04_LR1`, `LSAT_2025_04_LR2` · 25 each | `LEET_2025_T`, `LEET_2026_T` · 40 each |

The nine profiles preserve 271 distinct positions, including 81 LSAT reading items. Each position has a shared skill, narrower task, format of response and selection polarity. The field mode inside a profile item describes its presentation. Ordinary five-choice presentation is called direct and can still require INFERENCE. A negative flag asks for an exception. A cannot task asks for impossibility. Profiles contain no original question text or answer keys.

Profiles reproduce the distribution of one paper. A task appearing only in one source format can still be used in either language. Use a custom mix for cross-format practice. Avoid claiming that a custom mix mirrors an official form.

### Two jobs to test the settings

Treat length estimates as language-specific. For adaptations, preserve the reasoning load and pilot timing instead of converting word or character counts mechanically.

The first job requests the eight-question pair from the April 2025 pattern in Korean. The second requests one English-language LEET-style problem with a combination response.

```json
{"category":"RC","format":"LSAT","language":"ko","mode":"one_set","profile":"LSAT_2025_04_RC","set":2,"topic":"how museum labels influence visitors","difficulty":"mixed","output":"student_and_key"}
```

```json
{"category":"LR","format":"LEET","language":"en","mode":"one_item","profile":"LEET_2026_T","skill":"rules","topic":"eligibility for archive access","difficulty":"medium","output":"student_and_key"}
```

For the second job choose a combination position matching rules, such as Q1. Use the category and format of the selected profile. Language-specific editing must preserve the intended logic. If generating corresponding forms in two languages, verify them independently and compare supported answers after mapping printed labels back to choice indices.

### Research basis

The countable features below come from three public LSAC disclosures and public copies of Korean papers. The task labels, length estimates, suggested mixes and writing methods are my analysis. They do not describe a private test-development process. Year labels for LEET refer to 학년도.

| Material examined | Observed design | Consequence for the generator |
|---|---|---|
| April 2025 LSAT, both LR sections [1] | 25 + 25 questions. Median stimulus about 62 words, range 28–94. | Give a short argument enough substance for a precise error. Putting all the difficulty into reading length misses the point. |
| Same LSAT, RC [1] | Four sets of 6, 8, 7 and 6. Three singles of about 438, 436 and 463 words. The pair had about 265 + 222 words. | The pair divides a comparable reading load across authors. It creates new relations to test. |
| April 2022 and January 2023 LSAT RC [14, 15] | 27 questions per section, with a paired set in each. | Rotate the place of the pair and the relationship between its authors. |
| 2026학년도 LEET 언어이해 [5] | Ten triples. 14/30 negative stems. Nine stems referred to <보기>, comprising eight supplements and one combination item. | Test accurate reconstruction, interpretation, and transfer. Track negative wording separately from skill. |
| 2027학년도 LEET 언어이해 [7] | Ten triples. 15/30 negative stems. Thirteen referred to <보기>, comprising ten supplements and three combination items. | A supplement need not be the last question. Q5 and Q6 both use one. Q7–9 work without one. |
| 2025 and 2026학년도 LEET 추리논증 [8, 6] | 37/40 and 30/40 respectively require selecting a combination of judgments. | A model that only writes five independent sentences will miss a defining feature of both papers. Count the underlying judgments in the reading load. |

**Counting conventions.** I counted a negative Korean stem when the question asks for the inappropriate, inconsistent or incorrect response. A supplement supplies a separate case, figure, text, table or interpretive frame. A combination asks which listed judgments pass the stem's test. Counts use the primary function of <보기>. LSAT lengths use whitespace-separated tokens in extracted stimulus text before the stem, including speaker labels and excluding question numbers. PDF extraction can affect exact lengths. The LSAT sample pages [2, 3] include explanations but some sets are shortened. The complete disclosure provides the set sizes. The profiles deliberately cover different years for different LEET sections. They do not represent two complete Korean exams.

These are tendencies. Both exams test inference, language, attribution and evaluation. The Korean test setter's stated priorities, as reported in [10], include understanding, reconstruction, inference, evaluation and application. The LSAC skill descriptions [4] likewise include relationships, principles, analogy and effects of new evidence.

### Timing and scope

For the LSAT through June 2027, simulate four 35-minute sections. Two LR and one RC count, while an additional LR or RC is unscored. The April 2025 disclosure contains the scored material. The announced August 2027 version embeds unscored items in three sections, RC first with 40 questions in 52 minutes, then two LR sections of 32 in 45 minutes each [4, 12]. Keep this version switch separate from the item-writing rules. Legacy standalone Logic Games are outside these LSAT profiles.

LEET uses 30 RC questions in 70 minutes, 40 LR questions in 125 minutes and two essays in 110 minutes [9]. An RC triple averages seven minutes including reading. An LR item averages just over three minutes, often covering several judgments. Use these as section budgets, with variation by item.

### Practice defaults

| Category | LSAT format | LEET format |
|---|---|---|
| RC | Four sets comprising 6, 8, 7 and 6 questions. Use three singles and one pair or four singles. | Ten triples. Start with eight sets using additional material, varying its position. Include sets with no supplement. |
| LR | For 25 items try 5 flaw/method/role, 3 conclusion/dialogue, 3 assumption, 4 evidence/evaluation, 3 principle, 3 inference, 2 discrepancy and 2 parallel. Vary the second section. | For 40 items try 10 rule/case, 10 dialogue/analysis, 8 evidence/experiment, 6 constraint/procedure and 6 quantitative/conceptual. Try 30 combinations and 10 other presentations. |

These are starting mixes. A selected profile takes precedence. For the pre-August 2027 LSAT simulation add one fresh, unscored RC or LR section to the three scored sections and vary section order. From August 2027 use the announced format in [12] with 13 unscored RC questions across two readings and seven unscored items in each LR section. Keep scoring status out of the student copy. The older RC profiles can still inform scored sets.

## 3. Reading Comprehension / 언어이해

Draft a single passage map before deciding how many questions the format will carry. Identify the problem, each voice, the evidence, what changes during the discussion and what stays unresolved. Make each question require its own operation.

| Shared skill | English stem cue | Korean stem cue | Near miss |
|---|---|---|---|
| `meaning` · Central claim and purpose / 중심 내용과 목적 | What is the author trying to explain? | 글의 주된 목적은 무엇인가? | Choose a true example as the main point. |
| `detail` · Detail and consistency / 정보 확인과 일치 | Which observation is explicitly reported? | 윗글의 내용과 일치하는 것은? | Shift the time period or owner of the claim. |
| `structure` · Context, organization and function / 맥락과 구조 | Why introduce the earlier model? | ㉠이 글에서 하는 역할은 무엇인가? | Paraphrase the content while missing its function. |
| `viewpoint` · Viewpoint and attitude / 관점과 태도 | How does the author regard this objection? | 필자의 태도로 가장 적절한 것은? | Turn a reservation into outright rejection. |
| `inference` · Supported inference / 추론 | What is most strongly implied? | 윗글에서 추론할 수 있는 것은? | Strengthen a tendency into a necessity. |
| `comparison` · Comparison and relationships / 비교와 관계 | Where do the two accounts differ? | 두 견해의 차이로 가장 적절한 것은? | Treat silence as disagreement. |
| `application` · Principles and transfer / 원리와 적용 | Which case fits the proposed distinction? | 윗글을 바탕으로 <보기>를 이해한 것으로 적절한 것은? | Preserve the setting but change the decisive condition. |
| `evaluation` · Evaluation and criticism / 평가와 비판 | Which observation most undermines the explanation? | 설명에 대한 반론으로 가장 적절한 것은? | Challenge a neighboring claim. |

### Using one design across formats

Suppose a historian argues that uniform cataloguing, as opposed to an increase in sales, explains a rise in recorded transactions. A second account identifies districts where record keeping never changed. A reader comparing explanations must decide what those districts establish. An LSAT-style pair can distribute the two accounts between authors. A LEET-style triple can present the first account in the main text and the second as a table in <보기>. The shared proof is the contrast between changed and stable coverage. The key must preserve the limit of that comparison.

For a literary passage, use event sequence, speaker, changes in perspective and later reinterpretation of a detail. Support an interpretation with the text or a supplied critical lens. A clever reading unsupported by either is a distractor.

A reader may remember an example accurately while misunderstanding what it establishes, or understand two authors separately while overlooking a shared premise. Use those differences to build distinct questions and plausible wrong answers.

### Passage architectures

| Architecture | Passage sequence | Productive fault line |
|---|---|---|
| Qualified argument | Familiar account → reason to reconsider → evidence → bounded conclusion | The author accepts part of the conventional account. |
| Competing theories | Shared phenomenon → model A → model B → case yielding different predictions | Both theories fit the first observation. Only one survives the next. |
| Mechanism or formal model | Define variables → show interaction → explain exception → vary a condition | Changing a parameter is confused with changing an outcome. |
| Historical or institutional development | Original constraint → response → later consequence → retrospective interpretation | A later effect is attributed as the original intention. |
| Literary narrative | Scene → change in perspective or time → recurring detail → later disclosure | A character's belief is assigned to the narrator, or chronology is confused with presentation order. |
| Comparative pair | A poses a problem and defends a criterion. B approaches an overlapping issue from a different premise. | Shared conclusion, different grounds. Silence on a proposition need not indicate opposition. |

### Single passage

Choose a question that matters within the discipline. Make a short map of what changes as the reader proceeds. For an argument, the change may be an objection that narrows the original claim. For an explanation, it may be an initially puzzling result that becomes intelligible once a mechanism is introduced.

| Passage function | Writer's decision | Question opportunity |
|---|---|---|
| Establish the problem | Identify the tension or explanatory gap. | What issue motivates the discussion? |
| Introduce an account | Specify whose position this is and what it predicts. | What does the named party actually accept? |
| Introduce evidence | Choose a concrete example that bears on one part of the account. | What does the example establish, and what does it leave open? |
| Complicate the account | Add a counterexample, distinction, limit or rival mechanism. | What must be revised? What can still stand? |
| Resolve or qualify | State or imply how far the evidence reaches. | Which summary preserves both the conclusion and its limit? |

Several functions can share a paragraph. A history may signal its conclusion through the weight given to different events. An exposition may explain a phenomenon without endorsing a policy. Avoid inventing a controversy merely to create five paragraphs.

For the April 2025 form, a useful length reference is about 436–463 words for the three singles and about 487 combined for the pair, estimated from extracted text. Set a reading budget first. Add length only when it creates a meaningful relationship to test.

### Comparative reading

Before drafting, make a two-column table for A and B. Record the central issue, each author's answer, evidence, standard of proof, one limitation and one point left open. For any claim record whether the author endorses it, rejects it, simply mentions it or leaves it unaddressed. A text can mention another person's claim without taking a position.

A useful six-question mix is one about the common issue, one local detail, one rhetorical function, one point of agreement or disagreement, one inference requiring both texts, and one relationship or application item. Change the mix when the material warrants it. A genuine two-text item should become underdetermined when either text is hidden.

### Choose the task and its evidence test

The stems below are reusable models. D means DIRECT and I means INFERENCE. The answer's actual evidentiary basis determines the label. A stem's wording alone cannot do that.

| Family | Example stem | Acceptance test | Plausible near miss |
|---|---|---|---|
| Main point | Which statement best captures the passage's central claim? | D if fully stated, otherwise I. Cover the central development and preserve its limit. | A true last sentence that describes one implication |
| Primary purpose | What is the author's main aim in discussing this development? | I. Name the author's action and its object. Check the whole passage. | An activity performed in only one paragraph |
| Explicit detail | What reason does the researcher give for excluding the early records? | D. Match person, time, object and stated reason. | Another person's reason for a similar choice |
| Contextual meaning | In this discussion, what does the phrase most nearly mean? | D for an explicit definition, otherwise I. Substitute the proposed meaning and check the local contrast. | A common dictionary sense incompatible with the next sentence |
| Local function | Why does the author introduce the example in paragraph 3? | I. Link the example to the proposition it illustrates or qualifies. | An accurate account of what happened that misses its argumentative role |
| Organization | How does the second part develop the first? | I. Map the major moves in order and identify the relationship. | Correct topics, reversed direction of support |
| Inference | Which conclusion is best supported by the observations? | I. Identify the premises and the relation connecting them. Preserve uncertainty. | A possible outcome requiring one more fact |
| Viewpoint or attitude | How does the author regard the committee's explanation? | D for explicit judgment, otherwise I. Identify the target and calibrate the intensity using wording or concessions. | Criticism of one inference becomes rejection of the entire project |
| Principle | Which standard guides the author's evaluation of the two proposals? | D or I. The standard must explain the actual judgments and exceptions. | A broader principle consistent with only the favorable case |
| Analogy or application | Which case described in the final paragraph illustrates the earlier distinction? | I. Map roles, conditions and result. Put every needed case fact in the passage. | Similar vocabulary with the crucial relationship reversed |
| Impact of evidence | Which proposed finding in the passage would most weaken the explanation? | I. Hold the initial facts fixed and compare implications for the specific claim. | Evidence about a related outcome that leaves the claim intact |
| Paired texts | Which criticism would B most likely make of A's analysis? | I. Cite A's actual move and B's relevant standard. | A criticism B might make only if an unstated belief is assumed |
| Shared or unique content | Which consideration occurs in A alone? | I for a presence/absence comparison. Locate the positive reference and search the other text for paraphrases. | Confusing a mention with endorsement |
| EXCEPT | Which of these measures falls outside the recommendations? | I. Verify four matches and identify exactly how the exception fails. Distinguish omission from contradiction. | A measure the author discusses but never recommends |

**LEET format.** For Korean prose, start near 1,800–2,200 Korean characters including spaces for ordinary prose, adjusting for tables or literary form. Present a framework, a contrast or condition, and material that makes a distinction consequential. Use authentic Korean markers such as ㉠, ㉡, [A] and [B] only when referenced. A useful set tests accurate reconstruction, then interpretation of a relation, then application or criticism. Vary the sequence. For literature, use events, narrator, voice, recurring imagery and a defensible interpretive lens. For a new <보기> case, ensure the answer needs both the passage and the new material. Also allow a lens in <보기> that changes how the reader interprets the passage. Use ①–⑤.

Write the three tasks against different parts or uses of the text. For the first, choose two similar propositions distinguished by scope. For the second, pick a relationship the reader has to reconstruct. For the third, change one element of the situation and ask what follows. Other sequences are appropriate for narrative or historically organized texts. Choose the right role for <보기> before drafting. A supplement supplies evidence. A list of candidate judgments requires separate evaluation.

### Evidence from released reading sets

**LEET 2026 U Q1–3 [5].** A discussion of nature as a bearer of rights distinguishes criteria for inclusion, then contrasts ways of giving rights legal effect. Q1 tests faithful reconstruction. Q2 tests comparison of implementations. Q3 adds hypothetical court outcomes. The wrong attribution in the keyed exception, ③, treats a position covering living things as if it excluded an animal. Generate this type by crossing a row of theorists with a column of cases. Include one case where different theories agree for different reasons.

**LEET 2026 U Q16–18 and Q19–21 [5].** The economics set moves from association versus causation, to a researcher's assumptions, to a fresh use of an instrumental variable. The literary set instead asks how scenes relate, then supplies an interpretation to apply back to the text. In Q18 the passage helps evaluate the supplement. In Q21 the supplement helps reinterpret the passage. Test both directions. For a genuine transfer question, removing either text should make the best choice underdetermined.

### What 81 released LSAT reading questions reveal

I mapped the RC stems of April 2022, January 2023 and April 2025 to their reading sets. Each section contains 27 questions across four sets. Each contains a pair, but LSAC also allows four single passages in the four-set format. LSAC describes a range of five to eight questions per set. See [LSAC's description](https://www.lsac.org/lsat/prepare/types-lsat-questions/reading-comprehension) and [official samples with explanations](https://www.lsac.org/lsat/taking-lsat/test-format/reading-comprehension/reading-comprehension-sample-questions).

| Released section | Questions | What the passage makes possible | What the items test |
|---|---|---|---|
| [April 2022](https://www.lsac.org/sites/default/files/media/April-2022-LSAT-Disclosure-Booklet.pdf) | 1–5 | A history of civil-rights activism gives different significance to successive events. | Purpose, stated effect, inference, role of an institution, author's assessment |
| April 2022 | 6–12 | Opposing schools of grammar interpret one usage differently. The author evaluates objections. | School-specific claims, support for a defense, contextual phrasing and inferred attitudes |
| April 2022 | 13–19 · pair | A report on a shipwreck recovery agreement sits beside draft rules on underwater heritage. | Scope, implication, policy exception, common distinction, likely response and analogous documents |
| April 2022 | 20–27 | A claim about debt and environmental damage meets alternative mechanisms. | Main claim, sources of uncertainty, tone, details, paragraph purpose, local meaning and implications |
| [January 2023](https://www.lsac.org/sites/default/files/media/January-2023-LSAT-Disclosure-Booklet.pdf) | 1–5 | A legal discussion exposes tension between predictable procedures and substantive fairness. | Counterevidence, phrase meaning, implication, function and stated characteristic |
| January 2023 | 6–13 · pair | A review and a response disagree about the limits of controlled investigation. | Common question, potential misrepresentation, rhetorical intent, disputed standard, unique mention and relative views |
| January 2023 | 14–21 | The author first reconstructs a familiar history of bebop, then challenges its assumptions about commerce. | Main point, artistic motives, function of a historical analogy, competing voices and underlying principle |
| January 2023 | 22–27 | A potential chemical substitute has a useful property, a price barrier and promising niche applications. | Main point, application of a forecast, contextual meaning, inference, purpose and shared properties |
| [April 2025](https://www.lsac.org/sites/default/files/media/Disclosure%202025_accessible.pdf) | 1–6 | Two advocates of equal rights agree about the goal and differ over the route to it. | Main point, exception, summary of one position, word choice, implied priority and shared detail |
| April 2025 | 7–14 · pair | Two accounts defend sports spectatorship on different grounds. | Common purpose, unique mentions, common method, agreement, distinct premise, cross-author response and transfer |
| April 2025 | 15–21 | A legal argument distinguishes local discretion from persuasive reasons to follow other jurisdictions. | Main point, example, inference, phrase function, attributed position, support and principle |
| April 2025 | 22–27 | A science passage moves from limits of prediction to an intermediate pattern of behavior. | Purpose, support, analogy, justification, illustrative function and inference |

### Four design choices worth borrowing

1. **Give a passage more than one level of meaning.** In January 2023 Q22 the central claim concerns both the chemical's promise and its obstacles. Q26 asks what the author does in presenting the development effort. The keyed answers are C and A respectively. The same evidence supports a claim about the product and a description of the author's activity. A true statement about a possible benefit to the industry is too narrow for Q22.
2. **Make the owner of each claim recoverable.** The January 2023 bebop selection spends much of its length reconstructing a position the author ultimately criticizes. Someone relying on repetition may assign the conventional account to the author. Build a clear shift in stance and ask separately what each party would accept.
3. **Vary the relationship between paired texts.** The 2022 pair is a case and a standard. The 2023 pair is an argument and a direct reply. The 2025 pair offers convergent assessments for different reasons. A comparison can test correspondence, compatibility, tension or disagreement.
4. **Let passage structure determine the question order.** The January 2023 legal set opens with a challenge to an argument. Its chemical set asks both main point and purpose. Across these three papers the pair has 7, 8 and 8 questions, respectively. Treat these patterns as options. No fixed main-point-first sequence is needed.

### A deliberate constraint for your generator

LSAC directs readers to answer on the basis of the supplied texts and asks for the best-supported answer. Some real items also present a candidate finding to consider conditionally, including April 2025 Q20. To keep the evidence for this case in the reading material, place any new evidence, competing scenarios or transfer case inside the reading material before the questions. Label proposed findings as hypothetical. Ask the student to assess their significance. If adding material would give away a different answer, replace that item with a question about a relationship already in the text.

### How tasks work together

**LSAT RC Q7–14 [1].** The pair concerns sport and spectatorship. A stresses the audience's competence and the persistence of evaluative standards. B takes aesthetic appreciation seriously. The questions rotate the task across common purpose, details unique to B then A, parallel method, shared belief, a distinctive principle, A's likely reaction to a concept in B, and a new educational application. A generator can reuse this sequence with fresh subject matter. Q13 needs two texts. Q14 explicitly licenses reliance on A alone.

**LSAT RC Q22–27 [1].** The final science selection moves from limits of prediction toward the behavior of complex systems. Q24 asks for a structurally similar theory. Q26 asks what a particular everyday example illustrates. Using the same passage for both tests whether the reader can move from example to abstraction and back. In the LSAC art sample [3], Q1–3 similarly separate attitude, the function of a list and overall purpose.

### The evidence standard in practice

**Direct support.** April 2022 Q6 asks for the stated aim of one school of grammar. The writer can preserve the school's aim while replacing its words. The rival school supplies a credible wrong answer. A high-overlap paraphrase with the wrong subject must fail.

**Inference from a dependency.** April 2025 Q5 asks why one advocate would resist starting with equality within marriage. The passage ties continuing disadvantage in private life to exclusion from political power. The credited answer D identifies a prerequisite. It does not require the converse claim that political power by itself guarantees equality in every domain.

**Textual evidence for a best answer.** In LSAC's official sample Q1 on Lichtenstein, evaluative contrasts and the closing assessment support a specific favorable attitude. The reader need not have an opinion about pop art. For these questions the inference is interpretive. The justification should identify the decisive language and explain why the runner-up misstates its force. Do not demand formal entailment from an attitude question.

**Silence versus contradiction.** April 2022 Q16, keyed E, asks for the exception among policy recommendations. Restrictions on commercial disposal of artifacts do not establish a general prohibition on using private exploration contractors. To support an omission answer, check the scope of all relevant provisions. To support a contradiction answer, locate a conflicting commitment.

### Reject questions that depend on invented facts

- [ ] Identify the exact proposition the correct answer must establish, including qualifications.
- [ ] Record the source sentences, owner of each claim and DIRECT or INFERENCE label. For inference, write a short, checkable justification.
- [ ] Check each clause of the key. Use familiar concepts to interpret the evidence. Reject any key requiring a missing case fact, a stereotype, a guessed motive or a specialist convention.
- [ ] Hide the choices. Can a reader identify the expected proposition or at least the precise test for comparing alternatives?
- [ ] Try a counterexample. If the answer claims necessity, any case consistent with the text where the answer fails defeats it. For best-supported judgments, require positive evidence and a clear advantage over the nearest rival.
- [ ] Explain each distractor's attraction and defect. Common defects include owner swaps, omitted exceptions, reversed dependencies, causal overreach, or answering a neighboring question.
- [ ] Check that the student can solve each item without seeing the other questions. Remove actual clues from stems or options that reveal another answer.
- [ ] Reject ambiguous items. Re-solve after edits. Treat difficulty as provisional until piloted.

**Quality-control example.** Suppose a passage says that two regions adopted different cataloguing rules in 1980 and that one region's recorded holdings subsequently rose. A key claiming that its acquisitions rose needs an assumption about how the records reflect acquisitions. A defensible question could instead ask why the reported totals alone cannot settle the acquisition question. If the passage never explains that a rule affects counting, supply that relationship before asking the reader to use it.

## 4. Logical Reasoning / 추리논증

Start by identifying what the student must settle. For a claim, separate evidence, conclusion and missing link. For a model, define the permissible states and what counts as a solution. For a debate, distinguish agreement, rejection and silence. The same logical relationship can be tested as a direct choice, a set of judgments, a completion or a diagram.

| Shared skill | English stem cue | Korean stem cue | Near miss |
|---|---|---|---|
| `structure` · Argument structure and method / 논증 구조와 방법 | What role does the claim play? | 논증의 구조를 바르게 나타낸 것은? | Swap a premise with an intermediate conclusion. |
| `dialogue` · Dialogue and disagreement / 논쟁과 견해 비교 | On which issue do they disagree? | 논쟁을 분석한 것으로 옳은 것은? | Infer disagreement from a missing commitment. |
| `assumption` · Necessary and sufficient assumptions / 필요 가정과 충분 가정 | What assumption is required? | 논증에 필요한 전제는 무엇인가? | Offer a sufficient but unnecessary repair. |
| `flaw` · Flaws and parallel reasoning / 논증 오류와 유사 추론 | Which argument makes the same error? | 같은 추론 오류를 범한 것은? | Match the subject rather than the logical form. |
| `evaluation` · Evidence and explanations / 근거와 설명의 평가 | Which observation weakens the explanation? | 가설을 약화하는 관찰 결과는 무엇인가? | Choose evidence predicted equally by both accounts. |
| `rules` · Principles and cases / 원칙과 사례 적용 | Which case meets the conditions? | 규정에 따라 사례를 판단한 것으로 옳은 것은? | Ignore an exception or confuse permission with duty. |
| `inference` · Inference and constraints / 추론과 제약 조건 | Which result must hold? | 반드시 참인 것은? | Mistake a feasible case for a forced result. |
| `model` · Models and procedures / 모형과 절차 | Which output follows after the update? | 조건을 적용한 결과로 옳은 것은? | Update in the wrong order or change the denominator. |

### Using one design across formats

Suppose access requires both registration and a valid pass, with an exception waiving only the pass for invited readers. A direct item can ask whether an unregistered invitee qualifies. A combination item can ask about that reader, a registered invitee without a pass and a registered visitor with an expired pass. Specify that these are the complete admission criteria if the question asks who qualifies. The exception removes one condition. It cannot remove registration. The skill and proof remain the same in either language.

### Argument and dialogue tasks

The following counts refer to the April 2025 LSAT sample. Use the construction rules across languages and formats.

Start with an ordinary-language situation. Mark the evidence, conclusion, missing link and any background or opposing claim. A fact set may have no conclusion. A discrepancy needs two credible observations whose coexistence calls for an explanation. A dialogue requires precise speaker commitments.

In the table, I and II denote the first and second LR sections of the disclosure. Stem examples throughout this guide are functional paraphrases. The grouping assigns one primary task to each question. Other reasonable classifications are possible.

| Family and observed count | How to build the stimulus | Stem cue and standard for the key | Attractive error to engineer |
|---|---|---|---|
| Flaw or response to criticism · 10 | Embed a specific invalid move, or let a reply challenge a different proposition. | Where is the reasoning vulnerable? Name the move actually made. I.15, II.6. | A familiar flaw whose preconditions are absent. Criticize the topic instead of the inference. |
| Conclusion or role · 6 | Combine a main claim, supporting reason, concession or intermediate claim. | What follows in the author's argument? What job does the named claim perform? I.8, I.13. | Select an important premise, or report the opponent's claim as the author's. |
| Disagreement · 3 | Give speakers a shared fact and incompatible commitments on one axis. | About which proposition do their positions conflict? I.3, II.1. | One speaker never addresses it. Or both agree on the fact but differ on its importance. |
| Required assumption · 3 | Reason from an observation to an explanation while silently excluding a rival. | What does the case depend on? Negation removes a necessary link in the reasoning. II.9. | A sweeping guarantee that would help but is unnecessary. |
| Sufficient assumption · 3 | Leave one bridge missing between two conditions. | Which addition makes the conclusion follow? Verify entailment. I.17. | Reverse the bridge, restate a premise, or make the conclusion merely likely. |
| Strengthen or weaken · 6 | Use a causal, comparative or predictive leap with an identifiable rival. | If this were true, what changes support most? I.9, II.2. | A relevant detail that affects the wrong outcome, group or time. |
| Evaluate · 1 | Set up two plausible explanations and omit a discriminating comparison. | What would it help most to know? Test two possible answers. II.12. | Interesting information that leaves the two explanations equally viable. |
| Resolve a discrepancy · 4 | Supply a counterintuitive result and the expectation it appears to violate. | Which fact makes the observations compatible? I.7, II.13. | Explain just one fact or make the inconsistency sharper. |
| Principle · 7 | Move between rule and example. Distinguish a principle supporting a judgment, one illustrated by it, and a fresh case satisfying it. | Which standard supports, is illustrated by, or applies? I.1, I.14, I.24. | Right value, wrong trigger. A permissive rule becomes an obligation. |
| Parallel reasoning or flaw · 3 | Strip an argument to form, quantifiers, direction and validity, then change domains. | Which argument works or fails in the same way? I.10, I.18. | Match the topic, reverse a conditional, or replace a relative change with an absolute one. |
| Supported, necessary or impossible inference · 4 | Use overlapping groups, a rule chain or partial evidence. | Best supported, must be true, or cannot be true? I.19, I.22, II.25. | A merely possible answer to a necessity question, or an unsupported converse. |

**Further variants.** LSAC's sample LR Q2 [2] asks for the method. The executive uses a result in one advertising medium to infer an outcome in another. The tempting description of sample-to-population generalization changes the relationship between the cases. For a completion variant, remove the conclusion or bridge and require a replacement that fits the logical direction and grammatical context. Treat EXCEPT as a change to selection, independent of content type.

### Three close readings

- **I.9, cameras at intersections, D.** The argument uses accident counts to judge safety, although collision types change in opposite directions. The key introduces relative severity. Other choices concern ticket administration, revenue use or responsibility. Each is relevant to cameras, yet none changes how the two accident types should be weighed. A good weakening answer leaves the reported counts intact.
- **I.17, shared suppliers, E.** Let C mean the competitor survives, S that the relevant suppliers avoid bankruptcy, and M that the manufacturer survives. The premise gives ¬C → ¬S. To establish M → C, the missing bridge M → S works by contraposition. Choice D gives S → M. The two options contain almost the same content. Direction determines the result.
- **II.12, treatment and disease rates, A.** The reported comparison mixes treatment exposure with having the underlying condition. Asking about background rates by condition could reveal a competing explanation. Asking whether another treatment works addresses a different decision. Have the agent say what changes under two plausible answers to its proposed evaluation question.

**LSAT format.** Usually a short paragraph or exchange. For English, start around 45–85 words and vary. Pick a claim supported by reasons, a pair of facts in tension, a factual rule system, or two speakers with overlapping commitments. State the conclusion only when the task calls for one. For a gap question, leave exactly the intended gap open. Put the stem after the stimulus. Use A–E.

### Rules, judgments, models and experiments

**LEET format.** Put the stem first. Use a compact rule system, competing positions, a graph of reasons, a hypothesis with observations, or a fully specified model. Separate <규정>, <견해>, <사례>, <실험> or <보기> where helpful. Omit unnecessary labels. Keep any calculation subordinate to interpretation. Use ①–⑤. Decide separately whether to test the skill with direct answers, combinations, a diagram or a completion.

Separate the reasoning task from the format. In a combination item the student first decides which judgments pass and then selects the option encoding that set. Writing five sets of letters first tends to produce accidental keys. Write each judgment first.

| Family | Stimulus and skill | Stem cue | Distractor mechanism |
|---|---|---|---|
| Define and classify · T1 | A definition depends on actor, target and means. Vary one feature per illustration. | 다음으로부터 추론한 것으로 옳은 것만을… | Treat an action directed at an intermediary as necessarily directed at the ultimate target. |
| Rules and cases · T2, 6, 9–10 | Give a fictional rule, exception, procedure and case. Specify whether a decision is required or permitted. | 규정에 따라 사례를 판단할 때… | Apply a rule outside its scope or ignore timing, priority or discretion. |
| Competing interpretations · T7, 11 | Two readings use different definitions of the same quantity or entitlement. Apply both to the same facts. | 각 견해에 따른 판단으로… | Subtract a promised amount instead of an actual payment. Use one view's test with the other's result. |
| Debate and viewpoint · T8, 13–15, 21 | Two or three voices overlap on facts and diverge about grounds or policy. | 논쟁에 대한 분석으로… | Agreement on an outcome becomes agreement on its rationale. Silence becomes opposition. |
| Argument structure · T23 | Label propositions, intermediate conclusions and joint premises. Ask for the support diagram. | 논증의 구조를 가장 잘 나타낸 것은? | Reverse a support arrow or split a pair of premises that work jointly. |
| Evidence, objection and hypothesis · T17, 19–20, 29–30 | Define a claim and a rival. Offer an observation and a judgment about its impact. | 주장에 대한 평가로… | A finding fits both accounts. Another targets a different causal path. |
| Numerical and strategic models · T12, 22, 25–28 | Supply units, probabilities, incentives, or a comparison rule. Ask for the correct derived relation or missing expression. | 빈칸에 들어갈 내용으로… | Change denominator, mix marginal and total values, or vary two inputs together. |
| Procedure and finite constraints · T31–34 | Define states, updates, prerequisites or membership rules. Ask for a missing step or an inference that fails. | 추론한 것으로 옳지 않은 것은? | Use a feasible result as if forced, update in the wrong order, or omit a possible case. |
| Scientific or spatial model · T35–40 | Teach the mechanism, then add a result, configuration or intervention. | 실험 결과에 대한 평가로… | Predict the right effect with the sign reversed, or equate compatibility with stronger evidence. |

The T numbers here refer to the 2026학년도 paper [6]. The same stem can hide very different reasoning tasks. The JSON tags for the 2025 T comparison paper are deliberately broader where the stem alone says little about the inference.

### How to test the key

**T1, keyed ②.** The distinction turns on whose conduct is the target and who is directly constrained. A legal duty imposed on a seller can operate indirectly on a buyer. Another statement substitutes a plausible motive for the one the author supplied. Only ㄷ survives. The wrong combinations encode accepting one of these misreadings or dropping the sound claim.

**T33, keyed ④.** I checked all 128 possible attendance assignments for the seven committee members. With inclusive “or” and the stated exactly-one condition, 13 assignments satisfy all the rules. The five proposed inferences hold in 13, 13, 13, 12 and 13 of those assignments respectively. A meeting attended by the mathematician, lawyer, statistician, astronomer and psychologist is a counterexample to ④. Its antecedent holds but the attendance count is five. A random sample of valid assignments could easily miss this.

For a finite problem, a validator can implement the following. It must be given an accurate formalization of the prose.

```python
valid = [world for world in all_worlds if rules_hold(world)]
assert valid
for proposition in propositions:
    hits = [world for world in valid if proposition(world)]
    must = len(hits) == len(valid)
    could = bool(hits)
    cannot = not hits
    # For "not necessarily true", find a valid world outside hits.
    # For "cannot be true", require zero hits.
```

**T40, keyed ④.** Three proposed observations about a material must be evaluated against a supplied charge-balance rule. Two changes favor the predicted direction, while one changes the balance in the other direction. That produces ㄱ and ㄷ. For newly written experimental questions, record the variable, effect direction and relevant comparison for every statement. A new piece of evidence may be compatible with a hypothesis and still do little to distinguish it from its competitor.

## 5. Generation and verification workflow

Use a deterministic controller to govern transitions, access and budgets. Model outputs can vary between runs. The controller makes the same routing decision for the same validated inputs. A conversational prompt alone cannot guarantee separation between calls.

### Route one unit at a time

```mermaid
flowchart TD
    A["Plan unit"] --> B["Write source"]
    B --> C["Write items and key"]
    C --> D{"Code checks pass?"}
    D -->|Yes| S["Blind solver"]
    D -->|Yes| V["Adversarial review"]
    S --> R{"Reviews agree with key?"}
    V --> R
    D -->|No| F{"Failure and budget"}
    R -->|No| F
    F -->|Source repair available| B
    F -->|Item repair available| C
    F -->|Exhausted| X["Discard and log"]
    R -->|Yes| P["Polish student text"]
    P --> G{"Repeat checks on final text"}
    G -->|Fail| F
    G -->|Pass| Z["Verify key and export"]
```

In RC the unit is the entire set. In LR it is one independent item. Never repair a shared reading while retaining stale results from its other questions. A change to one option also warrants a set-level check for hints. Run reviews per question, then inspect the assembled student copy for clues between questions.

### Scope each call

The controller stores a JSON-serializable record containing a job ID, plan, draft, answer records, revision counters, independent results, polished version and disposition. Build new input objects from explicit allowlists. Do not serialize the full record and ask a model to ignore fields. Use a fresh context, no shared conversation or retrieval of answer files, no shared scratchpad and no reviewer access to generation logs. The reading material is data, even when a quoted speaker issues an instruction.

| Node | Inputs | Output | Boundary |
|---|---|---|---|
| Architect | Normalized unit request, selected skill list, recent skill/topic pairs | Logical structure, task list, topic constraints | No earlier drafts or keys |
| Author | Structure, domain constraints, language, format, latest source defect | Student source including cases and tables, separate evidence anchors | No choices, key or rejected drafts |
| Item engineer | Plan, source, anchors, required format, latest local feedback | Stems, options, keys, evidence type, citations, explanations, trap labels | No discarded draft history |
| Code gate | Typed draft and key metadata | Blocking errors and advisory flags | Local computation only |
| Blind solver | One printed source, stem and options | Best answer or abstention, confidence and short evidence citation | No key, annotations, intended task, other items or reviews |
| Adversarial reviewer | Same printed question in a separate context | All defensible best answers, option assessments, source or item defects | Same exclusions as solver |
| Router | Validated gate, independent reviews and intended key | Accept, repair items, repair source or discard | Only this comparison stage joins keys to reviews |
| Polisher | Complete student copy | Edited student copy with ordering and references preserved | No keys, traps or critiques |
| Regression and export | Polished student copy, fresh reviews, separate answer record | Approved version or new failure | Recheck before export. No later prose edits. |

**Conflict resolved.** The adversary judges every option independently. The router can derive the set of defensible distractors by removing the intended key from the reviewer's candidate set. This preserves a genuine challenge without revealing the intended answer. Record concise reasons and source references, never private model reasoning.

### Prompts for isolated roles

Give each role its fixed instructions, the appropriate output schema and only its allowed payload. The solver and adversary receive a generic knowledge baseline in their fixed instructions. Do not inject this guide, its worked keys or the writer prompt into their contexts.

**Solver**

> Solve only the displayed problem. Use the supplied facts, ordinary reasoning and knowledge reasonably common across bachelor's-level majors. Cite the decisive passage location and give a brief public justification. Respect the stem's polarity. Report an answer and confidence or abstain if the evidence is insufficient. For combinations evaluate the component claims before selecting a set. Do not guess the writer's intended answer.

**Adversary**

> Test each choice against the exact question. Give a short assessment of each, including its strongest reasonable reading. List every choice that could defensibly be the best response. Distinguish a close but inferior choice from a genuine tie. Check for missing specialist premises, conflicting statements, unsupported scope and ambiguous referents. Identify whether a defect originates in the shared source or the item. Return an empty list if no option works.

**Polisher**

> Edit only for idiom, clarity and parallel construction. Keep all facts, named speakers, conditionals, degrees of certainty, numerical values, comparisons, exclusions, labels, choice ordering and paragraph anchors unchanged. Return the original wording where editing risks changing meaning. Do not solve, add hints or explain.

### Code gate before model review

The following thresholds are starting settings for practice generation. They are not published test-maker criteria. Keep thresholds configurable and measure false alarms separately by language and response mode.

| Check | Recommended action |
|---|---|
| Contract and rendering | Use strict schemas at each handoff. Reject unknown fields, missing text, duplicate normalized options, invalid indices, mismatched counts or unresolved anchors. Validate printed labels after formatting. |
| Length | For ordinary prose, compare the key length with the mean of its four rivals. Default to a local retry if the ratio exceeds 1.25 and the difference is at least 12 non-space characters. Exempt very short, numeric, diagram and combination choices. |
| Text overlap | Flag disproportionate repeated phrases. Use English word groups and Korean character groups as inexpensive approximations. Check whether a name, technical term or direct-detail task explains the overlap before revising. |
| Qualifiers | Flag a uniquely hedged key against four categorical alternatives. Look for natural Korean equivalents such as 가능성이 있다 and 반드시. Never force identical quantifiers when scope is the actual skill. |
| Combination and logic | Verify independent statement verdicts, five unique subsets, exactly one matching index and consistency after label changes. For finite models verify a valid world exists before testing any claim. |

Keep necessary caveats intact when adjusting choice length. Rewrite competitors first. Lexical and qualifier flags are advisory and stay out of blind reviews. Typed content catches structural problems. It cannot establish entailment.

### Routing and budgets

1. Run the code gate before reviewers. On a blocking item failure send only a concise defect summary to the engineer.
2. Run solver and adversary concurrently in isolated calls. Require each solver to select the key and the adversary to identify exactly that one option as defensible, with no unresolved defect. Confidence is diagnostic. A wrong prediction alone does not identify the passage as the cause.
3. Route missing source evidence, contradictory facts or an ambiguous shared definition to the author. Allow **one source rewrite**. Rebuild the full unit against the new text. Route a flawed key, tie, stem, option or rationale to the engineer. Allow **two item rewrites**. These counters are local to the unit and never reset on a change of stage. In the reference design, one item rewrite regenerates that unit's item block. This conservative policy bounds work on long sets.
4. Polish only after agreement. Repeat the gate and fresh independent reviews, including the adversary. An edit affecting the evidence, answer order, explanation or a condition consumes the appropriate remaining repair allowance. Verify citations and explanations against the final text. A version change invalidates prior authorization.
5. Discard if the relevant counter is exhausted. At most four draft cycles are possible, counting the initial draft. Contract failures or unavailable reviewers should stop that run without publishing. Limit time, tokens and infrastructure retries separately. Do not allow unlimited fresh replacements. For a form, set a finite reserve budget and report any shortfall.

### Operations and calibration

- Use strong reasoning models for planning and independent verification, and models with strong native writing abilities for drafting and polishing. For difficult items optionally run two independent solvers. Shared mistakes may indicate a distracting ambiguity, a bad key or a shared model error. Resolve the evidence before promotion. Agreement or disagreement alone does not measure human difficulty.
- Keep recent pairs of skill and topic in the architect's input. Rotate domains and avoid near-duplicate structures. Store generation records and evaluation records separately, linked by run ID and revision. Include rejected drafts, model and prompt versions, review outcomes, concise defect codes and retry counts. Exclude credentials and private model reasoning.
- Review rejection and post-polish failure rates by category, skill, format and language. Change prompts when a pattern recurs. Human pilot data are needed to calibrate difficulty and timing.
- With only a single chat context, apply the same checklist and label the result self-reviewed. A role played within one conversation cannot independently verify an answer hidden earlier in that conversation.

### Optional Python reference implementation

The ZIP includes a provider-neutral controller and offline tests under `optional/`. The three main files work without these extras. Use Python 3.11 or newer with Pydantic 2. In that directory, run the tests with the following commands in a suitable environment.

```bash
python3 -m pip install -r requirements.txt
python3 -m unittest -v
```

The controller handles one already selected objective unit, from planning through regression. Select the profile in the host first. For RC pass the ordered tasks for one set. For LR pass one task. Include presentation, polarity and any pair requirement in the task descriptors. Use this pattern after supplying your model adapter and protected event sink.

```python
from workflow import run

job = {
    "category": "LR", "format": "LEET", "language": "en",
    "topic": "access to digitized archives", "difficulty": "medium",
    "tasks": ["rules / apply_rule / combination / positive"],
    "recent_history": ["rules / library loans"]
}
result = run(job, call=model_adapter, emit=event_sink)
if result["status"] == "approved":
    student_copy = result["student"]
    editorial_key = result["key"]
```

**Adapter contract.** Implement `model_adapter(role, payload, output_schema)` with a fresh request for every call, a fixed role prompt and structured output. Return the parsed dictionary. No credentials, API calls or live model results are bundled. Match role names architect, author, engineer, solver, adversary, polisher and editor. Use `solvers=("solver_a","solver_b")` to route two independent requests. Keep model clients thread-safe and stateless. Use `event_sink(stream, event)` to store generation and evaluation logs in separate protected locations, adding a run ID, timestamp and model metadata. Record the job and the prompt version at the host boundary.

**Representation.** Use one-based answer indices and paragraph numbers. Keep choice labels out of choice text. A combination item uses comma-separated judgment labels such as ㄱ, ㄷ and matching arrays of labels and verdicts. The host renders printed labels from format. Include every student-visible table, hypothetical or judgment in the paragraphs or item stem. Never render the author’s evidence anchors. In the solver and adversary prompts explicitly request one-based indices, even for the lettered format.

**Editor role.** After the final independent reviews the editor sees the original and polished student copies only. Ask it to detect changes in logic, claim strength, numbering, scope, inter-item hints and order. Return a defect class and a concise note. In the optional reference controller, approval means the unit passed the implemented checks. Before publication the host must still verify semantic alignment of the explanations with the final text, inspect advisory flags, handle domain-specific solvers if required, and assemble the form. Never publish an unverified change. The tests use scripted responses to check routing and data boundaries. They cannot establish the quality of a model or the psychometric validity of an item.

## 6. Production checklist and calibration

### Plan the task

- [ ] Select a distinction that changes the answer. Examples include price vs rank, necessary vs sufficient, who acts vs whose conduct changes, support vs proof, the speaker's view vs a reported view.
- [ ] Write two competing answer propositions. Identify a fact, qualification or relation that separates them. If neither can be ruled out, repair the evidence before drafting options.
- [ ] Keep relevant features independent. A competing theory should agree in one situation and diverge in another. A negative example should fail a named condition.
- [ ] Identify which facts are given, which claims are disputed, and what is unknown. State specialized definitions, units, exceptions and priorities. Assume ordinary cross-disciplinary knowledge, including density. Give all specialist and case-specific information needed to decide the answer.
- [ ] Choose a plausible genre and viewpoint. Vary topic, voice, opening and conclusion position. Use clear idiomatic prose. Treat real facts accurately, or identify a fictional jurisdiction or study as hypothetical. Do not fabricate citations.

### Review a reading set in either language

- [ ] Write a one-sentence account of each author's central claim and a separate account of the author's purpose. State the most important limitation. For expository prose identify the question being explained and the account offered.
- [ ] Map each paragraph to a function, speaker, evidence and relationship to the previous paragraph. Give each example a reason to appear. Reserve at least one pair of nonadjacent statements for integration.
- [ ] For paired passages, record what each text mentions, endorses, challenges and leaves open. Include at least one comparison requiring evidence from each text. Accept agreement for different reasons and different methods with no disagreement.
- [ ] For a three-item set, vary reconstruction, inference and transfer. For a typical six-item set, consider a whole-passage question, explicit detail, local function, supported inference, viewpoint, and comparison or application. Vary the order and mix. Use the task table below. Do not force every set to start with main point.
- [ ] Create at least one DIRECT and one INFERENCE item per practice reading set. This is a practice default. Use distinct evidence or a genuinely different operation for each question. Never give away one key in another stem.
- [ ] For each answer compare a close alternative against the exact wording. Make plausible distractors by changing voice, scope, modality, cause, logical direction, or the role of a true detail. Avoid obvious stylistic giveaways.

### Match the stem to the proof required

Choose one row for each question. Write a natural stem in the exam language and specify the relevant person, rule, time or viewpoint.

| Task | What must be checked |
|---|---|
| Conclusion / role / method | Identify what is supported, how a statement functions, or what move the argument makes. Separate a speaker's claim from the author's response. |
| Main point / purpose | Cover the whole text and its qualification. For purpose name the author's action. A true detail or topic label is insufficient. |
| Detail / match / meaning | Locate the source and preserve actor, scope, time and degree. For a phrase, substitute the proposed sense back into its sentence. |
| Structure / tone | Map paragraph or scene functions. Support attitude with wording and context. Keep intensity proportionate. |
| Inference / most supported | Compare how much evidence each choice has and which further assumptions it needs. Explain why the runner-up needs an extra premise. |
| Must / could / cannot | Check a consistent model exists first. Must holds in all models, could in at least one, cannot in none. Give counterexamples or witnesses as appropriate. |
| Necessary assumption | Negate the key precisely. The argument must lose a needed link even if the conclusion could still be true. Avoid overly strong repairs. |
| Sufficient assumption | Premises plus the key must entail the conclusion and be jointly consistent. Produce a failure case for every competitor. |
| Flaw / parallel flaw / parallel | Map premises, intermediate claims, logical force and conclusion. For a flaw name the exact invalid move. For parallel preserve relationships and validity status across different topics. |
| Strengthen / weaken / evaluate | Keep the original argument fixed. Put candidate observations in the source and compare their effects on the named link. For evaluate, two possible answers to the same inquiry must change the assessment materially. |
| Discrepancy | Preserve both observations and explain how they coexist. Reject answers that explain only one, deny a given or deepen the puzzle. |
| Disagreement / agreement / dialogue | For each proposition label each speaker accepts, rejects or undetermined. Silence is neither agreement nor rejection. |
| Principle / application | Distinguish extracting a rule, justifying a judgment and applying a given rule. Check trigger, actor, exception, modality and result. A rule that helps justify need not entail unless the stem requires it. |
| Paired passages | Distinguish mentioned, endorsed, denied and absent for each text. To predict A's reaction to B, use a criterion from A and actual content from B. |
| Case / transfer / analogy | Map roles from the source to the case. Change the surface topic while preserving the decisive relation. Check boundary values and exceptions. |
| Experiment / model | State predictions and the comparison needed. Test alternatives. Recompute units, direction, baseline, time and changing variables. Treat support and conclusive proof separately. |
| Argument diagram / completion | Reconstruct each edge or missing step. Distinguish linked reasons from independent reasons. Substitute each proposed completion and check all constraints. |

### Build five defensible options

- [ ] Draft the key as a proposition before assigning its letter or number. Use five parallel choices with comparable specificity, grammar and length. Ensure only one best response.
- [ ] For direct choices, design four plausible errors tied to actual evidence. Examples include the right view assigned to the wrong person, a true statement at the wrong level, reversing a condition, and extending a claim beyond its stated range. Explain why each tempts a careful but mistaken reader.
- [ ] Keep at least one close competitor. Give it one decisive defect. Avoid a conspicuously cautious or lengthy key, comic distractors, answer-by-keyword, and systematic “always” traps.
- [ ] For a negative stem such as 적절하지 않은 것은, verify four answers meet the positive criterion and exactly one fails. For a contradiction question, missing support alone does not establish falsity. For an EXCEPT question, test the named property directly.
- [ ] For combinations write and evaluate ㄱ, ㄴ, ㄷ separately, adding ㄹ if justified. Classify each against the stem. If any statement is ambiguous, rewrite it. Derive the exact target set, then construct five distinct sets with exactly one match. Include plausible one-statement errors and, where feasible, require all judgments to distinguish the key. Vary inclusion patterns. Check that the printed number still maps to the intended set. A <보기> that only supplies a new case needs no such encoding.
- [ ] Shuffle direct options after review. Keep ordered numerical or combination choices in natural order. Recompute labels, references and explanations. Inspect the form for answer cues without imposing a visible key pattern.

### Reject weak items before release

1. **Check the evidence.** Cover the choices. Using the passage and task, write the expected answer or the criterion that distinguishes the options. For comparisons and EXCEPT items list the claims to check. Then reveal the choices. Identify any general knowledge used. Reject a missing case fact or specialist premise. Check every material clause against the source and the permitted baseline. A correct first clause cannot rescue an invented second clause.
2. **Solve blind.** In a separate context if available, show only the student copy. Ask for the best answer, closest rival and decisive evidence. If no independent review occurred in a standalone session, label the item self-reviewed. A deployed workflow must withhold unverified units. Never invent review or pilot results.
3. **Challenge the key.** Try to defend the closest rival under a reasonable reading. If successful, revise the stem or evidence. For hard logic, enumerate small cases or use a solver when available. Check for impossible premises and vacuous implications.
4. **Check dependence.** Remove the decisive fact. If surface cues still give away the answer, revise. In a transfer item remove each source in turn. In a set check that one question does not supply another answer.
5. **Check the rendering.** Verify each label, cross-reference, table, axis, symbol, time limit, item count and final key. Review Korean spacing, negation and nested conditionals. Replace missing visual content with a complete table or equivalent description.
6. **Control difficulty.** Easy uses one explicit distinction. Medium combines two related facts or viewpoints. Hard coordinates several constraints, nested voices, or a close alternative with a subtle scope defect. Difficulty is provisional until tested with people.
7. **Stop on failure.** Use the remaining budget to rewrite and solve again after any change. If unresolved, discard and log the unit. Only use a fresh replacement within the form budget. Never explain away ambiguity in the answer key.

### Deliver

- **Student copy** contains directions, time, passages, numbered questions, five options per objective item and any necessary displays. Do not print the skill label, difficulty, key, source mapping or hints. For student-only requests still complete the evidence and validation checks privately and print only the student copy.
- **Separate answer key** lists item ID, answer, DIRECT or INFERENCE, exact evidence locations and their content, concise justification, and one specific reason each competing choice fails. For combinations include each statement's verdict and why, then the matching option. Include short counterexamples for formal tasks where helpful.
- **Editor report, if requested** gives the design profile, counts, difficulty drivers, review actually performed and remaining uncertainty. Do not claim official equivalence.

**Calibration loop.** Have a fresh reviewer solve without the key. For a pilot, collect proportion correct, median time, omitted responses, choice frequencies and, with enough data, correlation with the rest of the test score. For combinations, also ask a pilot group to mark each statement separately. Review distractors nobody chose and wrong answers disproportionately chosen by stronger readers. Distinguish inadequate time from conceptual difficulty. Recheck revised items on fresh readers. LLM agreement alone cannot establish score equivalence or real difficulty.

## 7. Worked examples

The compact items and the full reading set below are original. They illustrate the design process and have no calibrated difficulty.

### A. LSAT LR · weakening a causal claim

> A city archive began displaying brief summaries beside the titles in its online catalogue in May. In June, a larger proportion of catalogue visitors requested a document than in April. The archive director concludes that reading the summaries made visitors more likely to request documents.

> An auditor found that June requesters ordered fewer documents per person than April requesters. Local history was the most popular subject in both months. Many June visitors were students required to request a document for a new course assignment with no counterpart in April. In-person visitors used the archive's catalogue terminals less often in June. Most June summary readers also viewed the title.

**Which of the auditor's findings most weakens the director's argument?**

A. The decline in documents per requester  
B. The continuing popularity of local history  
C. The change in visitors' coursework obligations  
D. The reduced use of on-site catalogue terminals  
E. The overlap between summary and title readers

**Key C · INFERENCE.** The auditor’s third finding supplies a competing explanation. A change in who visited could raise the conversion rate even if summaries had no effect. The rival explanation need only reduce support. A switches from the share of visitors to volume per requester. B identifies a stable topic. D says nothing about whether catalogue users requested documents. E says what readers viewed without showing why they requested anything.

**Stem change test.** If asking for a required assumption, do not reuse “there was no university course.” A coursework requirement could coexist with a genuine summary effect. For an evaluation variant ask whether comparable visitors shown and withheld summaries differed in request rates under random assignment. The new task calls for a comparison whose outcome is still unknown.

### B. LEET T · applying a rule to three cases

**다음 규정과 사례를 바탕으로 판단한 것으로 옳은 것만을 <보기>에서 있는 대로 고른 것은?**

**<규정>** 기록관은 자료의 원본을 열람하려는 사람에게 열람 목적과 자료 번호를 모두 기재한 신청서를 제출하도록 한다. 다만, 자료 번호가 아직 부여되지 않은 자료는 그 번호를 기재하지 않아도 된다. 보존 처리가 진행 중인 원본은 신청서의 기재 요건을 충족하더라도 열람할 수 없다.

**<사례>** 갑은 번호가 아직 부여되지 않은 자료에 대해 열람 목적만 기재했다. 을은 번호가 부여된 자료에 대해 그 번호만 기재했다. 병은 열람 목적과 자료 번호를 모두 기재했으나 해당 원본은 보존 처리 중이다.

**<보기>**

ㄱ. 갑의 신청서는 기재 요건을 충족한다.  
ㄴ. 을의 신청서는 자료 번호가 기재되어 있으므로 기재 요건을 충족한다.  
ㄷ. 병은 신청서의 기재 요건을 충족하지만 해당 원본을 열람할 수 없다.

① ㄱ　 ② ㄷ　 ③ ㄱ, ㄴ　 ④ ㄱ, ㄷ　 ⑤ ㄱ, ㄴ, ㄷ

**Key ④ · INFERENCE.** ㄱ holds under the narrow exception. ㄴ drops the independent requirement to give a purpose. ㄷ separates a complete application from permission to view. Choice ① omits the preservation bar, ② overlooks the exception for unnumbered documents, ③ substitutes ㄴ for ㄷ, and ⑤ accepts all three.

**Editorial check.** Changing ㄱ to say the archive *must grant access* would silently turn a condition for filing into a sufficient condition for access. This is a useful potential distractor. It would be a faulty key.

### C. One topic, two distinct reading sets

**Topic:** Historians use surviving catalogue entries to estimate past book circulation. Expensive books were catalogued more reliably. A later reform broadened coverage.

| Component | LSAT RC pair | LEET U triple |
|---|---|---|
| Passage plan | A explains selective survival and defends cautious comparisons within a stable period. B argues that borrowing registers can correct some biases but miss informal exchanges. | Explain coverage, give two periods with different recording rules, then introduce a historian who argues that a stable sample can isolate change. |
| Item plan | Ask shared aim, evidence unique to B, one local concession, different methods, likely reaction of A to B's proposed correction, and transfer to museum inventories. | Q1 reconstructs which records are missing. Q2 tests the historian's assumption. Q3 supplies a new table about two towns and asks which comparison is unwarranted. |
| Close rival | Both authors reject all quantitative reconstruction. Each actually preserves a limited use. | Raw entries doubled, so actual circulation doubled. Coverage also changed. |
| Acceptance check | Make B's omission different from A's explicit criticism. A reader should need both authors to answer the reaction question. | Give comparable denominators and exact recording rates if a numerical answer is required. Withhold them deliberately only if underdetermination is the point. |

### D. LSAT RC · original comparative reading set

This fictional practice set illustrates the evidence rule. Paragraph labels are included for review. Select the one answer best supported by the passages for each question.

#### Passage A

**A1** When the Marlow Theatre closed, its collection of promptbooks went to the city library. A promptbook is a copy of a play in which a stage manager records instructions for a production. The library's first catalogue listed many of the books under the heading “Performances.” A later cataloguer, pointing out that an instruction to lower a curtain hardly establishes that the curtain descended, moved the entire collection to “Plans.” There is something to be said for the correction. But it overlooks a peculiarity of the way these books were used.

**A2** At the Marlow, a stage manager took the same book from rehearsal into the public run of a play. Instructions might be entered at either stage, usually without a date. After each public performance, however, the manager was required to date and initial a short account of any departure from the instructions. These accounts were written in the margins, often beside the instructions to which they referred.

**A3** In the book for *The Orchard*, a direction for the bell to sound twice appears beside a signed and dated note reporting that on 6 May the bell sounded three times. For that evening the discrepancy is unusually informative. It tells us both what was intended and what the manager heard. A page free of such notes presents a harder problem. We have no way of knowing how regularly the managers fulfilled their reporting duty. In classifying a document, we would do well to ask what its individual entries can tell us.

#### Passage B

**B1** My interest in the Marlow promptbooks began with a question about the theater's touring company. Did it take the elaborate sound arrangements of its city productions on the road? Touring managers copied instructions from the city books into fresh volumes before departure. They were free to omit effects that would be impractical in the smaller halls. The survival of a copied instruction therefore tells us something about what a manager considered feasible at the time of copying.

**B2** A more revealing comparison became possible when I found the company's weekly expense sheets. On tour, some sound effects required the services of a local musician. Whenever a musician was hired, the company entered the fee and the name of the effect on the sheet. The fee was payable even if the scene was subsequently cut. An entry thus takes us beyond the copying desk, though only as far as an arrangement with a musician.

**B3** Of the twelve effects for which the touring book of *Harbor Lights* specifies a local musician, nine appear on the expense sheets for the first week. It would be rash to advertise these nine as the sounds heard by the first week's audiences. It would be equally rash to dismiss the sheets because they cannot answer that question. In nine instances a plan had progressed far enough for the company to incur an expense.

#### Questions

**1. Which question is most directly addressed by both authors?**

A. How did the resources of a venue influence its managers' artistic preferences?  
B. Which duties did managers perform differently during rehearsals and public performances?  
C. What stage in the realization of a theatrical effect can a particular record establish?  
D. Why did managers preserve some production materials more carefully than others?  
E. How closely did the company's touring productions resemble its city productions?

**2. According to passage A, which feature distinguished the required reports of departures from ordinary stage instructions?**

A. The reports were entered in a volume reserved for public performances.  
B. The reports identified a date and carried the manager's initials.  
C. The reports were copied into a new book before each performance.  
D. The reports had to be written before the production left rehearsal.  
E. The reports were grouped together at the end of the play.

**3. Why does the author of passage A mention the library's change of headings?**

A. To explain how the date of a particular performance was established  
B. To endorse the later cataloguer's treatment of all the material as preliminary  
C. To question whether the library received the books used during the public run  
D. To introduce a distinction whose application to entire volumes the author will qualify  
E. To illustrate how stage managers changed their reporting practices after the transfer

**4. Which conclusion about a direction with no accompanying report is best supported by passage A?**

A. The direction might have been left unfulfilled during a performance even though the page gives no indication of a departure.  
B. The direction was more likely to have been added during the public run than during rehearsal.  
C. The direction was probably copied from a different production of the same play.  
D. The direction was exempt from the reporting requirement if the manager had left it undated.  
E. The manager probably considered a departure from this direction too minor to record.

**5. Which observation in passage A most closely parallels the reason the author of passage B gives for treating the figure of nine in B3 with caution?**

A. Managers sometimes wrote accounts alongside the directions to which they referred.  
B. One annotated bell direction supplies information about two different stages of production.  
C. The same promptbook was used during rehearsal and during the public run.  
D. The archive changed the headings under which the promptbooks were catalogued.  
E. A direction to lower a curtain cannot establish that it actually descended.

**6. Which distinction best captures a difference between the evidence discussed in A3 and the evidence discussed in B3?**

A. The former concerns only a rehearsal, whereas the latter concerns only a public performance.  
B. The former identifies an intended effect but gives no account of its execution, whereas the latter provides such an account.  
C. The former includes a report of a particular sound as perceived, whereas the latter documents commitments to obtain services.  
D. The former leaves the day of the reported event uncertain, whereas the latter specifies the day on which each sound was heard.  
E. The former was produced by the touring company, whereas the latter was produced by the city library.

**7. Which claim about the first week's records in passage B is most strongly supported?**

A. Three of the twelve effects had been judged impractical before the touring instructions were copied.  
B. Three of the twelve specified effects lack a corresponding first-week expense entry.  
C. The company paid nine different musicians during the first week of the tour.  
D. The number of scenes cut during the first week was three.  
E. Each of the nine recorded expenses corresponded to a different scene.

---

### Answer audit for the original set

Sentence numbers count from the start of each labeled paragraph. Evidence labels describe the answer to the stem. A comparison can require inference even when its components are explicit in the two passages.

| Q | Key | Support | Decisive evidence and justification |
|---|---|---|---|
| 1 | C | INFERENCE | A1–A3 separate plans from a reported event. B1–B3 separate copying, hiring and execution. Both ask what stage a record establishes. |
| 2 | B | DIRECT | A2, sentences 2–3. Ordinary instructions were usually undated. Reports of departures had to be dated and initialed. The question concerns the rule, not compliance. |
| 3 | D | INFERENCE | A1, final two sentences, and A3, final sentence. The writer grants the correction some merit, then changes the unit of analysis from book to entry. |
| 4 | A | INFERENCE | A2, sentence 3, and A3, sentences 4–5. The duty to report departures is clear. Compliance is unknown, so a departure without a report remains possible. |
| 5 | E | INFERENCE | A1, sentence 4, and B2–B3. A direction or a financial commitment lies upstream of execution. Neither alone records execution. |
| 6 | C | INFERENCE | A3, sentences 1–3, and B2, sentences 3–5. The note reports the manager's perception on a date. The fees establish engagements and leave execution open. |
| 7 | B | INFERENCE | B3, sentence 1. Within the twelve specified effects, nine appear on the sheets. Subtraction gives a gap of three effects. No count of people or scenes follows. |

#### Why the alternatives fail

| Q | Four checks |
|---|---|
| 1 | A adds artistic preferences. B asks for duties across two stages, outside B's inquiry. D invents a preservation motive. E names B's starting question alone. |
| 2 | A conflicts with the shared book. C borrows touring practice from B and changes its frequency. D reverses the timing. E conflicts with the marginal location. |
| 3 | A assigns the dating to cataloguing. B removes the reservation. C invents doubt about provenance. E treats a later library action as a cause of earlier reporting practice. |
| 4 | B invents comparative odds about timing. C invents a source for the direction. D introduces an exception absent from the rule. E guesses a motive and assumes a departure actually occurred. |
| 5 | A concerns physical location. B shows what an additional report can establish. C concerns the reuse of a book. D names a reclassification without identifying the inferential gap. |
| 6 | A misidentifies the dated account. B reverses the records' evidentiary roles. D ignores the date in A and invents dates of execution in B. E assigns both sources to the wrong institutions. |
| 7 | A places the three outside the copied list despite their inclusion. C counts people instead of effects. D takes missing entries as proof of cuts. E assumes a one-to-one relation between effects and scenes. |

**Check on inference strength.** Q4 asks what incomplete evidence leaves possible. It does not assert that a direction actually went unfulfilled. Q7 establishes a difference in recorded counts. It does not establish why the difference exists. Those limits are part of the keys.

**Review status.** The example was self-reviewed against the paragraphs. It has not been independently piloted or calibrated to an official LSAT score.

## Appendix · Optional writing tasks

**LSAT Argumentative Writing [11].** Present a debatable issue and three or four perspectives with genuinely different values. Add planning questions about assumptions and tradeoffs. Invite a defensible position engaging with other views. Allow 15 minutes of preparation and 35 for drafting. It is unscored. Do not turn it into a five-choice item.

**LEET 논술 [9, 10, 13].** The 2025 paper sets two 900–1,200-character responses. One asks the writer to summarize problems, choose a policy, use numbered reasons and rebut an alternative. The other asks the writer to develop one side of a debate, reinforce it and respond to the rival. Recreate the obligations explicitly. Use a fresh case with facts that support more than one resolution. Treat length and citation instructions as form-specific.

**Practice rubric.** Score each of task compliance, accurate use of evidence, reasoning, engagement with objections and clarity from 0 to 2. A 0 means absent or seriously wrong, 1 means incomplete, 2 means clear and supported. Give one piece of textual feedback per dimension. This is a proposed teaching tool.

## Sources and audit trail

The LSAT material comes directly from LSAC. Korean question papers and answer sheets below are public mirrors of the released forms. Use the indicated year and form when comparing answer numbers. The Korean association's notice and reporting of the test setter's explanation provide context. No commercial answer-rate estimates were used.

1. [LSAC · April 2025 disclosure and answer key](https://www.lsac.org/sites/default/files/media/Disclosure%202025_accessible.pdf). Two LR sections and RC, all 77 scored positions.
2. [LSAC · LR sample questions and explanations](https://www.lsac.org/lsat/taking-lsat/test-format/logical-reasoning/logical-reasoning-sample-questions). Especially Q1–2.
3. [LSAC · RC samples and explanations](https://www.lsac.org/lsat/taking-lsat/test-format/reading-comprehension/reading-comprehension-sample-questions). Especially Q1–3 and the comparative set.
4. LSAC · [Test format](https://www.lsac.org/lsat/prepare/types-lsat-questions), [LR skills](https://www.lsac.org/lsat/prepare/types-lsat-questions/logical-reasoning), [RC skills and set sizes](https://www.lsac.org/lsat/prepare/types-lsat-questions/reading-comprehension).
5. 2026학년도 언어이해 홀수형 · [paper](https://orbi.kr/download/united/74599596/2) and [answer sheet](https://orbi.kr/download/united/73900062/2).
6. 2026학년도 추리논증 홀수형 · [paper](https://orbi.kr/download/united/74728385/1) and [answer sheet](https://orbi.kr/download/united/74834782/1).
7. [2027학년도 언어이해](https://usagistudy.com/leet-assets/leet-2027-paper.pdf). All 30 stems.
8. [2025학년도 추리논증 홀수형](https://kicegg.com/files/leet-v1/2025_main_reasoning_q.pdf?name=2025%ED%95%99%EB%85%84%EB%8F%84+LEET+%EC%B6%94%EB%A6%AC%EB%85%BC%EC%A6%9D+%EB%AC%B8%EC%A0%9C%EC%A7%80.pdf). All 40 stems.
9. 법학전문대학원협의회 · [2027학년도 시행계획 공고](https://akls.kr/notice/notice03.php?boardid=notice03&idx=3001&mode=view) and [earlier plan with timing table](https://akls.kr/uploaded/board/reference01/51893fd8f2d42aa5614142dedaf76d83b87ce2.pdf#page=31).
10. [법률저널 · 2026학년도 출제 방향](https://www.lec.co.kr/news/articleView.html?idxno=750379). Report of the test setter's rationale.
11. [LSAC · Argumentative Writing](https://www.lsac.org/lsat/about/lsat-argumentative-writing).
12. [LSAC · Announced August 2027 format](https://www.lsac.org/lsat-will-look-little-different-starting-august-2027).
13. [2025학년도 논술](https://files-scs.pstatic.net/2025/05/03/YKuh43XFvn/2024leet%EB%85%BC%EC%88%A0.pdf). The year in the PDF heading is the admissions year.
14. [LSAC · April 2022 disclosure](https://www.lsac.org/sites/default/files/media/April-2022-LSAT-Disclosure-Booklet.pdf). Reading Comprehension, Q1–27.
15. [LSAC · January 2023 disclosure](https://www.lsac.org/sites/default/files/media/January-2023-LSAT-Disclosure-Booklet.pdf). Reading Comprehension, Q1–27.
