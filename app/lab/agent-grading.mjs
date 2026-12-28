// Compare extracted values in the answer only. A model can mention both
// values in its explanation and still finish with the wrong pair.
export function gradeValues(answer, kind, expected) {
  const pattern = {
    quantity: /\b\d+\b/g,
    color:
      /\b(?:red|green|blue|purple|yellow|orange|pink|white|black|brown|gray|grey)\b/gi,
    appointment:
      /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi,
  }[kind];
  const values = (answer.match(pattern) ?? []).map((v) => v.toLowerCase());
  const target = expected.map((v) => String(v).toLowerCase());
  // A quoted value can be restated before the next one. Require both the
  // first mentions and the final values to agree, with no extra candidates.
  const distinct = [...new Set(values)];
  const tail = values.slice(-target.length);
  const correct =
    distinct.length === target.length &&
    target.every((v, i) => distinct[i] === v && tail[i] === v);
  return { values, correct };
}
