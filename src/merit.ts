export function rankResults(rows: any[]) {
    const sorted = [...rows].sort((a, b) => {
        return (
            Number(b.normalized) - Number(a.normalized) ||
            Number(a.wrong) - Number(b.wrong) ||
            String(a.dob || '9999-12-31').localeCompare(
                String(b.dob || '9999-12-31')
            ) ||
            a.id.localeCompare(b.id)
        );
    });
    return sorted.map((row, index) => ({
        ...row,
        rank: index + 1
    }));
}
