export type Candidate = {
  id: string;
  time: number;
  prefs: string[];
  accessible: boolean;
};

export type Centre = {
  id: string;
  district: string;
  capacity: number;
  accessible: boolean;
};

// Candidate allocation

export function allocate(
  candidates: Candidate[],
  centres: Centre[]
) {

  const remaining = new Map(
    centres.map(c => [c.id, c.capacity])
  );

  const districts = new Map<string, Centre[]>();

  // Group centres by district

  for (const centre of centres) {

    if (!districts.has(centre.district)) {
      districts.set(centre.district, []);
    }

    districts.get(centre.district)!.push(centre);
  }

  // Deterministic centre ordering

  for (const list of districts.values()) {

    list.sort((a, b) =>
      a.id.localeCompare(b.id)
    );

  }

  // Accessible candidates receive priority

  const sorted = [...candidates].sort((a, b) => {

    if (a.accessible !== b.accessible) {
      return Number(b.accessible) -
        Number(a.accessible);
    }

    return a.time - b.time ||
      a.id.localeCompare(b.id);

  });

  // Allocate examination centres

  return sorted.map(candidate => {

    let assigned: string | null = null;

    for (const district of candidate.prefs) {

      const available =
        districts.get(district) || [];

      let centre: Centre | undefined;

      if (candidate.accessible) {

        // Accessible candidates require
        // accessible examination centres

        centre = available.find(c =>
          c.accessible &&
          remaining.get(c.id)! > 0
        );

      } else {

        // Ordinary candidates first use
        // non-accessible centres

        centre = available.find(c =>
          !c.accessible &&
          remaining.get(c.id)! > 0
        );

        // Use remaining accessible seats
        // when necessary

        if (!centre) {

          centre = available.find(c =>
            remaining.get(c.id)! > 0
          );

        }
      }

      if (centre) {

        assigned = centre.id;

        remaining.set(
          centre.id,
          remaining.get(centre.id)! - 1
        );

        break;
      }
    }

    return {
      id: candidate.id,
      centre: assigned
    };

  });
}

// Answer evaluation

export function score(
  answers: (string | null)[],
  key: (string[] | null)[]
) {

  let raw = 0;
  let wrong = 0;

  key.forEach((correct, i) => {

    if (correct === null) {

      raw++;

    } else if (answers[i] != null) {

      if (correct.includes(answers[i]!)) {

        raw++;

      } else {

        raw -= 0.25;
        wrong++;

      }
    }

  });

  return { raw, wrong };
}

// Shift-wise normalisation

export function normalize(
  rows: {
    id: string;
    shift: string;
    raw: number;
  }[]
) {

  if (rows.length === 0) return [];

  function stats(values: number[]) {

    const mean =
      values.reduce((sum, x) => sum + x, 0) /
      values.length;

    const variance =
      values.reduce(
        (sum, x) => sum + (x - mean) ** 2,
        0
      ) / values.length;

    return {
      mean,
      sd: Math.sqrt(variance)
    };

  }

  const groups = new Map<string, number[]>();

  for (const row of rows) {

    if (!groups.has(row.shift)) {
      groups.set(row.shift, []);
    }

    groups.get(row.shift)!.push(row.raw);

  }

  const overall = stats(
    rows.map(r => r.raw)
  );

  const shiftStats = new Map<
    string,
    { mean: number; sd: number }
  >();

  for (const [shift, values] of groups) {

    shiftStats.set(
      shift,
      stats(values)
    );

  }

  return rows.map(row => {

    const s = shiftStats.get(row.shift)!;

    const normalized = s.sd
      ? ((row.raw - s.mean) / s.sd) *
          overall.sd + overall.mean
      : overall.mean;

    return {
      ...row,
      normalized: Number(normalized.toFixed(2))
    };

  });
}