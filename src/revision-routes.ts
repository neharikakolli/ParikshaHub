export function selectShiftKey(data: any, shift: string) {
    // Support existing answer key format
    if (Array.isArray(data)) {
        return data;
    }
    const key = data[String(shift)];
    if (!Array.isArray(key)) {
        throw Error('Answer key missing for shift ' + shift);
    }
    return key;
}
export function registerRevisionRoutes(route: any, q: any) {
    route('get', '/me/changes/:oldVersion/:newVersion',
        async (r: any) => {
        if (r.user?.role !== 'candidate') {
            throw Error('Candidate access required');
        }
        const { oldVersion, newVersion } = r.params;
        const result = await q(`
            SELECT p.version, p.data, p.reason, a.revision
            FROM scoring.publications p LEFT JOIN scoring.publication_audit a ON a.version=p.version
            WHERE p.version IN ($1,$2) AND release_at <= public.exam_now()
        `, [oldVersion, newVersion]);
        const oldPublication = result.rows.find(
            (x: any) => x.version === oldVersion
        );
        const newPublication = result.rows.find(
            (x: any) => x.version === newVersion
        );
        const before = oldPublication?.data.find(
            (x: any) => x.id === r.user.id
        );
        const after = newPublication?.data.find(
            (x: any) => x.id === r.user.id
        );
        if (!before || !after) {
            throw Error('Published results not available');
        }
        return {
            oldVersion,
            newVersion,
            previousRank: before.rank ?? null,
            revisedRank: after.rank ?? null,
            rankImprovement:
                before.rank != null && after.rank != null
                ? Number(before.rank) - Number(after.rank)
                : null,
            previousWrongAnswers: before.wrong,
            revisedWrongAnswers: after.wrong,
            correctionReason: newPublication.reason,
            revision: newPublication.revision ?? null,
            previousRevision: oldPublication.revision ?? null,
            previousRaw: Number(before.raw),
            revisedRaw: Number(after.raw),
            previousNormalized: before.normalized,
            revisedNormalized: after.normalized,
            rawDifference: Number(
                (Number(after.raw) - Number(before.raw)).toFixed(2)
            ),
            normalizedDifference: Number(
                (after.normalized - before.normalized).toFixed(2)
            ),
            explanation:
                'Marks recalculated using the revised answer key and shift normalization.'
        };
    });
}

