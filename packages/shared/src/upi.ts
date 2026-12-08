/** Builds a upi://pay deep link that opens GPay/PhonePe/Paytm on a phone. */
export function buildUpiLink(params: { upiId: string; name: string; amount?: number; note?: string }): string {
    const query = new URLSearchParams({ pa: params.upiId, pn: params.name, cu: 'INR' });
    if (params.amount && params.amount > 0) query.set('am', (params.amount / 100).toFixed(2));
    if (params.note) query.set('tn', params.note.slice(0, 50));
    return `upi://pay?${query.toString()}`;
}
