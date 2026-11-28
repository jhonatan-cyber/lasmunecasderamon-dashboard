export function nextSequenceValue({
  currentMaximum,
  lastValue,
  wasCalled,
  minimumValue,
  maximumValue,
  slot
}) {
  if (slot !== 0 && slot !== 1) throw new RangeError('Node slot must be 0 or 1.');

  const minimum = BigInt(minimumValue);
  const sequenceMaximum = BigInt(maximumValue);
  const persistedLast = BigInt(lastValue);
  const sequenceFloor = wasCalled ? persistedLast : persistedLast - 1n;
  const dataFloor = currentMaximum === null ? minimum - 1n : BigInt(currentMaximum);
  let next = [dataFloor, sequenceFloor, minimum - 1n].reduce((maximum, value) =>
    value > maximum ? value : maximum
  );
  next += 1n;
  if (Number(next % 2n) !== slot) next += 1n;
  if (next > sequenceMaximum) throw new RangeError('Sequence has no remaining IDs for the configured node slot.');
  return next.toString();
}

export function quoteIdentifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}