export function allocateShifts(
    candidates: any[],
    centres: any[],
    shifts = ['1', '2', '3']
) {
    const remaining = new Map<string, number>();
    const scribes = new Map<string, number>();
    const ordered = [...centres].sort(
        (a, b) => a.id.localeCompare(b.id)
    );
    for (const centre of ordered) {
        for (const shift of shifts) {
            const key = `${centre.id}:${shift}`;
            remaining.set(key, centre.capacity);
            scribes.set(key, centre.scribes ?? 0);
        }
    }
    const sorted = [...candidates].sort(
        (a, b) => a.time - b.time ||
        a.id.localeCompare(b.id)
    );
    const seen = new Set<string>();
    return sorted.map(candidate => {
        if (seen.has(candidate.id)) {
            throw Error('Duplicate candidate ID');
        }
        seen.add(candidate.id);
        for (const district of candidate.prefs) {
            for (const centre of ordered) {
                if (centre.district !== district) continue;
                if (candidate.accessible && !centre.accessible) {
                    continue;
                }
                for (const shift of shifts) {
                    const key = `${centre.id}:${shift}`;
                    if ((remaining.get(key) ?? 0) <= 0) continue;
                    if (
                        candidate.scribe &&
                        (scribes.get(key) ?? 0) <= 0
                    ) continue;
                    remaining.set(
                        key,
                        remaining.get(key)! - 1
                    );
                    if (candidate.scribe) {
                        scribes.set(key, scribes.get(key)! - 1);
                    }
                    return {
                        id: candidate.id,
                        centre: centre.id,
                        shift,
                        accessible: !!candidate.accessible,
                        scribe: !!candidate.scribe
                    };
                }
            }
        }
        return {
            id: candidate.id,
            centre: null,
            shift: null,
            accessible: !!candidate.accessible,
            scribe: !!candidate.scribe
        };
    });
}
export function reallocateCancelled(
    candidates: any[],
    centres: any[],
    assignments: any[],
    cancelledCentre: string
) {
    const unaffected = assignments.filter(
        a => a.centre !== cancelledCentre
    );
    const affectedIds = new Set(
        assignments
            .filter(a => a.centre === cancelledCentre)
            .map(a => a.id)
    );
    const affected = candidates.filter(
        c => affectedIds.has(c.id)
    );
    const available = centres.filter(
        c => c.id !== cancelledCentre
    );
    const replacements: any[] = [];
    const pending = [...affected];
    for (const shift of ['1', '2', '3']) {
        const capacity = available.map(centre => {
            const occupied = unaffected.filter(
                a => a.centre === centre.id &&
                     a.shift === shift
            );
            return {
                ...centre,
                capacity: Math.max(
                    0,
                    centre.capacity - occupied.length
                ),
                scribes: Math.max(
                    0,
                    (centre.scribes ?? 0) -
                    occupied.filter(a => a.scribe).length
                )
            };
        });
        const allocated = allocateShifts(
            pending,
            capacity,
            [shift]
        ).filter(a => a.centre !== null);
        replacements.push(...allocated);
        const ids = new Set(allocated.map(a => a.id));
        for (let i = pending.length - 1; i >= 0; i--) {
            if (ids.has(pending[i].id)) {
                pending.splice(i, 1);
            }
        }
    }
    return {
        unaffected,
        replacements,
        unassigned: [...pending.map(c => c.id), ...[...affectedIds].filter(id => !affected.some(c => c.id === id))]
    };
}
