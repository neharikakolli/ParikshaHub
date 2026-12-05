import { createHash } from 'node:crypto';
export function cardToken(objectKey: string) {
    return createHash('sha256')
        .update(objectKey)
        .digest('hex');
}
export function registerCardVerification(app: any, q: any) {
    app.get('/verify/:token', async (req: any, res: any) => {
        try {
            const token = req.params.token;
            res.setHeader('Cache-Control', 'no-store');
            if (!/^[a-f0-9]{64}$/.test(token)) {
                return res.status(400).json({ valid: false });
            }
            const result = await q(`
                SELECT c.id
                FROM allocation.cards c
                JOIN allocation.seats s ON s.id=c.id
                WHERE c.token=$1
                AND c.revision=s.revision
            `, [token]);
            const valid = !!result.rowCount;
            return res.json({
                valid,
                status: valid ? 'VALID' : 'INVALID'
            });
        } catch {
            return res.status(500).json({
                error: 'Verification unavailable'
            });
        }
    });
}
