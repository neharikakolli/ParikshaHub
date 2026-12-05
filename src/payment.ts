export const EXAM_FEE = 500;
export function calculateFee(waiverEligible: boolean): number {
    return waiverEligible ? 0 : EXAM_FEE;
}
export function reconcilePayment(
    current: string,
    incoming: string
): string {
    if (current === 'success') {
        return 'success';
    }
    if (incoming === 'success') {
        return 'success';
    }
    if (incoming === 'failed') {
        return 'failed';
    }
    return current || 'pending';
}
export function validatePaymentAmount(
    amount: number,
    waiverEligible: boolean
): boolean {
    return amount === calculateFee(waiverEligible);
}
