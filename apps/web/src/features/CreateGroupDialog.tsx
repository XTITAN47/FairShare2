import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Field, FormError, Input, Select } from '../components/ui/field';
import { errorMessage } from '../lib/api';
import { groupApi, keys } from '../lib/queries';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB'];

export function CreateGroupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const [name, setName] = useState('');
    const [currency, setCurrency] = useState('INR');
    const navigate = useNavigate();
    const qc = useQueryClient();
    const create = useMutation({
        mutationFn: () => groupApi.create({ name: name.trim(), currency }),
        onSuccess: (group) => {
            void qc.invalidateQueries({ queryKey: keys.summary });
            void qc.invalidateQueries({ queryKey: keys.groups });
            onOpenChange(false);
            setName('');
            navigate(`/groups/${group.id}?welcome=1`);
        }
    });

    function submit(e: FormEvent) {
        e.preventDefault();
        if (name.trim()) create.mutate();
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title="New group" description="A trip, your flat, a dinner club: anything you split costs for.">
            <form onSubmit={submit} className="space-y-4 pt-2">
                <Field label="Name">{(p) => <Input {...p} autoFocus placeholder="Goa, Dec 2026" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
                <Field label="Currency" hint="Used for every expense in this group.">
                    {(p) => (
                        <Select {...p} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                            {CURRENCIES.map((c) => (
                                <option key={c}>{c}</option>
                            ))}
                        </Select>
                    )}
                </Field>
                <FormError message={create.error ? errorMessage(create.error) : null} />
                <Button type="submit" block size="lg" loading={create.isPending} disabled={!name.trim()}>
                    Create group
                </Button>
            </form>
        </Dialog>
    );
}
