import { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { unparse } from 'papaparse';
import AuthContext from '../../context/AuthContext';
import useSocketEvents from '../../hooks/useSocketEvents';
import QRCodeModal from '../layout/QRCodeModal';
import MemberList from './components/MemberList';
import ExpenseList from './components/ExpenseList';
import './GroupDetail.css';
import './GroupErrorStyles.css';
import './SettlementPlanIntegration.css';

const GroupDetail = () => {
    const { id } = useParams();
    const { user, socket } = useContext(AuthContext);
    const navigate = useNavigate();
    const [group, setGroup] = useState(null);
    const [expenses, setExpenses] = useState([]);
    const [settlements, setSettlements] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [newMemberEmail, setNewMemberEmail] = useState('');
    const [newMemberPhone, setNewMemberPhone] = useState('');
    const [inviteMethod, setInviteMethod] = useState('email');
    const [qrModalOpen, setQrModalOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState(null);
    const memberTotals = useMemo(() => {
        // paid/share are lifetime totals; balance is what is still outstanding
        // (unsettled shares only, in paise), matching the server's settlement plan.
        const totals = {};
        const entry = (memberId) => {
            totals[memberId] = totals[memberId] || { paid: 0, share: 0, balancePaise: 0 };
            return totals[memberId];
        };
        expenses.forEach((expense) => {
            const payerId = String(expense.paidBy.user);
            entry(payerId).paid += Number(expense.amount || 0);
            expense.splitAmong.forEach((split) => {
                const memberId = String(split.user);
                entry(memberId).share += Number(split.amount || 0);
                if (memberId !== payerId && !split.settled) {
                    const paise = Math.round(Number(split.amount || 0) * 100);
                    entry(memberId).balancePaise -= paise;
                    entry(payerId).balancePaise += paise;
                }
            });
        });
        Object.values(totals).forEach((t) => { t.balance = t.balancePaise / 100; });
        return totals;
    }, [expenses]);

    const refreshLedger = useCallback(async () => {
        try {
            const [expensesRes, settlementRes] = await Promise.all([
                axios.get(`/expenses/group/${id}`),
                axios.get(`/expenses/settlement/${id}`)
            ]);
            setExpenses(expensesRes.data);
            setSettlements(settlementRes.data);
        } catch (err) {
            console.error('Error refreshing group ledger:', err);
        }
    }, [id]);

    const refreshGroup = useCallback(async () => {
        try {
            const res = await axios.get(`/groups/${id}`);
            setGroup(res.data);
        } catch (err) {
            console.error('Error refreshing group:', err);
        }
    }, [id]);

    // Initial load: the three requests run in parallel. Live updates come from the socket.
    useEffect(() => {
        let cancelled = false;
        const fetchGroupData = async () => {
            setLoading(true);
            try {
                const [groupRes, expensesRes, settlementRes] = await Promise.all([
                    axios.get(`/groups/${id}`),
                    axios.get(`/expenses/group/${id}`),
                    axios.get(`/expenses/settlement/${id}`)
                ]);
                if (cancelled) return;
                setGroup(groupRes.data);
                setExpenses(expensesRes.data);
                setSettlements(settlementRes.data);
            } catch (err) {
                if (cancelled) return;
                setError(err.response?.data?.message || 'Error fetching group data');
                console.error('Error fetching group data:', err);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        fetchGroupData();
        return () => { cancelled = true; };
    }, [id]);

    const isThisGroup = (data) => data && String(data.groupId) === String(id);

    useSocketEvents(socket, {
        expense_added: (data) => {
            if (!isThisGroup(data)) return;
            setExpenses((prev) => (
                prev.some((expense) => expense._id === data.expense._id)
                    ? prev
                    : [data.expense, ...prev].sort((a, b) => new Date(b.date) - new Date(a.date))
            ));
            axios.get(`/expenses/settlement/${id}`)
                .then((res) => setSettlements(res.data))
                .catch((err) => console.error('Error refreshing settlement plan:', err));
        },
        settlement_update: (data) => {
            if (isThisGroup(data)) refreshLedger();
        },
        expense_deleted: (data) => {
            if (!isThisGroup(data)) return;
            setExpenses((prev) => prev.filter((expense) => expense._id !== data.expenseId));
            axios.get(`/expenses/settlement/${id}`)
                .then((res) => setSettlements(res.data))
                .catch((err) => console.error('Error refreshing settlement plan:', err));
        },
        member_removed: (data) => {
            if (!isThisGroup(data)) return;
            if (String(data.userId) === String(user._id)) {
                navigate('/dashboard');
                return;
            }
            refreshGroup();
        },
        member_added: (data) => {
            if (isThisGroup(data)) refreshGroup();
        },
        invitation_response: (data) => {
            if (isThisGroup(data)) refreshGroup();
        },
        group_deleted: (data) => {
            if (isThisGroup(data)) navigate('/dashboard');
        }
    });

    // One request settles every matching expense with that member.
    const settleWith = async (action, counterpartyId, failureMessage) => {
        try {
            await axios.post(`/expenses/group/${id}/settle`, { action, userId: counterpartyId });
            await refreshLedger();
        } catch (err) {
            setError(err.response?.data?.message || failureMessage);
            console.error(`Error running settlement action "${action}":`, err);
            setTimeout(() => setError(''), 5000);
        }
    };

    const handleInviteMember = async (e) => {
        e.preventDefault();

        try {
            // Determine which field to use based on invite method
            const inviteData = inviteMethod === 'email'
                ? { email: newMemberEmail }
                : { phone: newMemberPhone };

            const res = await axios.post(`/groups/${id}/invitations`, inviteData);
            setGroup(res.data.group);            // Clear input fields
            setNewMemberEmail('');
            setNewMemberPhone('');

            // Show success message
            setError('');

            // Scroll to top of page on success
            window.scrollTo({
                top: 0,
                behavior: 'smooth'
            });

            // Build appropriate success message
            const invitedContact = inviteMethod === 'email' ? newMemberEmail : newMemberPhone;
            setSuccessMessage(`Invitation sent to ${invitedContact} successfully!`);

            // Clear success message after 5 seconds
            setTimeout(() => {
                setSuccessMessage('');
            }, 5000);

        } catch (err) {
            // Scroll to top of page on error
            window.scrollTo({
                top: 0,
                behavior: 'smooth'
            });

            setError(err.response?.data?.message || 'Failed to invite member');
            console.error('Error inviting member:', err.response?.data || err);

            // Clear error message after 7 seconds
            setTimeout(() => {
                setError('');
            }, 7000);
        }
    };

    const handleRemoveMember = async (userId) => {
        // Scroll to top of page
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });

        try {
            if (window.confirm('Are you sure you want to remove this member?')) {
                await axios.delete(`/groups/${id}/members/${userId}`);
                // Update the group state immediately
                setGroup(prevGroup => ({
                    ...prevGroup,
                    members: prevGroup.members.filter(member => member.user !== userId)
                }));
                // Show success message
                setSuccessMessage('Member has been removed from the group');
                // Clear success message after 5 seconds
                setTimeout(() => {
                    setSuccessMessage('');
                }, 5000);
            }
        } catch (err) {
            // Add pulse animation to error message for unsettled expenses
            const errorMsg = err.response?.data?.message || 'Failed to remove member';
            setError(errorMsg);

            // Add pulse class to error display for visual emphasis
            const errorElement = document.querySelector('.alert-danger');
            if (errorElement && /settle up/i.test(errorMsg)) {
                errorElement.classList.add('pulse');

                // Remove the pulse class after the error disappears
                setTimeout(() => {
                    errorElement.classList.remove('pulse');
                }, 7000);
            }

            // Clear error message after 7 seconds
            setTimeout(() => {
                setError('');
            }, 7000);

            console.error('Error removing member:', err);
        }
    };

    const handleDeleteExpense = async (expense) => {
        try {
            if (!window.confirm('Are you sure you want to delete this expense?')) return;
            await axios.delete(`/expenses/${expense._id}`);
            setExpenses(prevExpenses => prevExpenses.filter(item => item._id !== expense._id));
            const settlementRes = await axios.get(`/expenses/settlement/${id}`);
            setSettlements(settlementRes.data);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to delete expense');
            console.error('Error deleting expense:', err);
            setTimeout(() => setError(''), 5000);
        }
    };

    const handleExportCSV = () => {
        const rows = expenses.map(expense => ({
            Date: new Date(expense.date).toISOString(),
            Description: expense.description,
            Payer: expense.paidBy.name,
            'Total Amount': Number(expense.amount).toFixed(2),
            'My Share': Number(
                expense.splitAmong.find(split => split.user === user._id)?.amount || 0
            ).toFixed(2)
        }));
        const csv = unparse(rows);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const safeGroupName = group.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
        link.href = url;
        link.download = `fairshare-${safeGroupName || 'group'}-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    // Leave group handler for non-owners
    const handleLeaveGroup = async () => {
        if (!group || group.createdBy === user._id) return;

        // Scroll to top of page
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });

        if (!window.confirm('Are you sure you want to leave this group?')) return;
        try {
            await axios.post(`/groups/${id}/leave`);
            // Redirect to dashboard
            navigate('/dashboard');
        } catch (err) {
            // Add pulse animation to error message for unsettled expenses
            const errorMsg = err.response?.data?.message || 'Failed to leave group';
            setError(errorMsg);

            // Add pulse class to error display for visual emphasis
            const errorElement = document.querySelector('.alert-danger');
            if (errorElement && /settle up/i.test(errorMsg)) {
                errorElement.classList.add('pulse');

                // Remove the pulse class after the error disappears
                setTimeout(() => {
                    errorElement.classList.remove('pulse');
                }, 7000);
            }

            // Clear error message after 7 seconds
            setTimeout(() => {
                setError('');
            }, 7000);

            console.error('Error leaving group:', err);
        }
    };

    // Function to open QR code modal
    const openQrModal = async (member) => {
        try {
            // Show loading state
            setSelectedUser({
                ...member,
                loading: true,
                paymentQRCode: null
            });
            setQrModalOpen(true);

            // Get latest user data with QR code
            const userRes = await axios.get(`/users/${member.user}`);

            // Update the user with their latest data including QR code
            setSelectedUser({
                ...member,
                loading: false,
                paymentQRCode: userRes.data.paymentQRCode
            });

            console.log("User QR Code:", userRes.data.paymentQRCode);
        } catch (err) {
            console.error('Error fetching user QR code:', err);
            // Still open modal but without QR code and with error state
            setSelectedUser({
                ...member,
                loading: false,
                error: true,
                paymentQRCode: null
            });
        }
    };

    if (loading) {
        return (
            <div className="container loading-container">
                <div className="loading-spinner">
                    <i className="fas fa-circle-notch fa-spin"></i>
                </div>
                <p>Loading group details...</p>
            </div>
        );
    }

    if (!group) {
        return (
            <div className="container error-container">
                <div className="error-icon">
                    <i className="fas fa-exclamation-triangle"></i>
                </div>
                <h2>Group Not Found</h2>
                <p>The group you're looking for doesn't exist or you don't have access to it.</p>
                <Link to="/dashboard" className="btn btn-primary">
                    Return to Dashboard
                </Link>
            </div>
        );
    }

    return (<section className="container">
        <Link to="/dashboard" className="btn btn-light">
            <i className="fas fa-arrow-left"></i> Back to Dashboard
        </Link>        <div className="group-header">
            <h1>{group.name}</h1>
            <p>{group.description}</p>
        </div>

        {error && (
            <div className={`alert alert-danger ${error.includes('unsettled expenses') ? 'pulse' : ''}`}>
                <i className="fas fa-exclamation-triangle"></i> {error}
            </div>
        )}
        {successMessage && <div className="alert alert-success">{successMessage}</div>}            <div className="group-actions">
            <Link to={`/expenses/add/${id}`} className="btn btn-primary">
                <i className="fas fa-plus-circle"></i> Add Expense
            </Link>
            <Link to={`/expenses/settlement/${id}`} className="btn btn-success group-tab">
                <i className="fas fa-exchange-alt"></i> View Settlement Plan
            </Link>
            <Link to={`/expenses/analysis/${id}`} className="btn btn-info group-tab">
                <i className="fas fa-chart-pie"></i> View Expense Analysis
            </Link>
            <button className="btn btn-light" onClick={handleExportCSV} disabled={expenses.length === 0}>
                <i className="fas fa-file-csv"></i> Export CSV
            </button>
            {/* Show Leave Group button for non-owners */}
            {group.createdBy !== user._id && (
                <button className="btn btn-danger" onClick={handleLeaveGroup}>
                    <i className="fas fa-sign-out-alt"></i> Leave Group
                </button>
            )}
        </div>

        <div className="group-content">
            <MemberList
                group={group}
                user={user}
                memberTotals={memberTotals}
                inviteMethod={inviteMethod}
                newMemberEmail={newMemberEmail}
                newMemberPhone={newMemberPhone}
                onRemoveMember={handleRemoveMember}
                onOpenQrModal={openQrModal}
                onInviteMethodChange={(event) => setInviteMethod(event.target.value)}
                onEmailChange={(event) => setNewMemberEmail(event.target.value)}
                onPhoneChange={(event) => setNewMemberPhone(event.target.value)}
                onInviteMember={handleInviteMember}
            />
            <div className="settlement-section">
                <div className="payments-to-make">
                    <h2><i className="fas fa-arrow-up"></i> Payments You Need to Make</h2>
                    {settlements.filter(settlement => settlement.from.id === user._id).length === 0 ? (
                        <div className="empty-state">
                            <i className="fas fa-check-circle empty-icon"></i>
                            <p>You don't have any pending payments to make.</p>
                        </div>
                    ) : (
                        <div className="settlement-list user-payments">
                            {settlements
                                .filter(settlement => settlement.from.id === user._id)
                                .map((settlement, index) => {
                                    // Check if any expenses related to this settlement are pending settlement
                                    const hasPendingSettlement = expenses.some(expense =>
                                        expense.paidBy.user === settlement.to.id &&
                                        expense.splitAmong.some(split =>
                                            split.user === user._id && split.pendingSettlement
                                        )
                                    );

                                    return (
                                        <div key={index} className={`settlement-item ${hasPendingSettlement ? 'pending' : ''}`}>
                                            <div className="settlement-header">
                                                <h3>
                                                    <span className="pay-to">Pay to: {settlement.to.name}</span>
                                                </h3>
                                                <span className="settlement-amount">Rs. {settlement.amount.toFixed(2)}</span>
                                            </div>

                                            <div className="settlement-actions">
                                                {hasPendingSettlement ? (
                                                    <div className="waiting-settlement">
                                                        <span className="waiting-badge">
                                                            <i className="fas fa-clock"></i> Waiting for Settlement
                                                        </span>
                                                        {/* Cancel button */}
                                                        <button
                                                            className="btn btn-outline-secondary btn-sm"
                                                            onClick={() => settleWith('cancel', settlement.to.id, 'Failed to cancel settlement request')}
                                                        >
                                                            <i className="fas fa-times"></i> Cancel
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <>                                                        <button
                                                        className="btn btn-primary btn-sm"
                                                        onClick={() => settleWith('request', settlement.to.id, 'Failed to mark for settlement')}
                                                    >
                                                        <i className="fas fa-check-circle"></i> Mark for Settlement
                                                    </button>

                                                        <button
                                                            className="btn btn-info btn-sm"
                                                            onClick={() => {
                                                                // Find recipient in group.members
                                                                const recipient = group.members.find(member => member.user === settlement.to.id);
                                                                if (recipient) {
                                                                    openQrModal(recipient);
                                                                }
                                                            }}
                                                        >
                                                            <i className="fas fa-qrcode"></i> Pay
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                    )}
                </div>

                <div className="payments-to-receive">
                    <h2><i className="fas fa-arrow-down"></i> Payments You'll Receive</h2>
                    {settlements.filter(settlement => settlement.to.id === user._id).length === 0 ? (
                        <div className="empty-state">
                            <i className="fas fa-check-circle empty-icon"></i>
                            <p>You don't have any pending payments to receive.</p>
                        </div>
                    ) : (
                        <div className="settlement-list user-receipts">
                            {settlements
                                .filter(settlement => settlement.to.id === user._id)
                                .map((settlement, index) => {
                                    // Check if there are any pending settlements related to this user
                                    const hasPendingConfirmation = expenses.some(expense =>
                                        expense.paidBy.user === user._id &&
                                        expense.splitAmong.some(split =>
                                            split.user === settlement.from.id && split.pendingSettlement
                                        )
                                    );

                                    return (
                                        <div key={index} className="settlement-item">
                                            <div className="settlement-header">
                                                <h3>
                                                    <span className="receive-from">From: {settlement.from.name}</span>
                                                </h3>
                                                <span className="settlement-amount receive">Rs. {settlement.amount.toFixed(2)}</span>
                                            </div>

                                            {hasPendingConfirmation && (
                                                <div className="settlement-confirm-actions">
                                                    <span className="pending-badge">
                                                        <i className="fas fa-bell"></i> Payment Pending Confirmation
                                                    </span>
                                                    <div className="confirmation-buttons">
                                                        <button
                                                            className="btn btn-success btn-sm"
                                                            onClick={() => settleWith('confirm', settlement.from.id, 'Failed to confirm settlement')}
                                                        >
                                                            <i className="fas fa-check"></i> Confirm Receipt
                                                        </button>
                                                        <button
                                                            className="btn btn-danger btn-sm"
                                                            onClick={() => settleWith('reject', settlement.from.id, 'Failed to reject settlement')}
                                                        >
                                                            <i className="fas fa-times"></i> Reject
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                        </div>
                    )}
                </div>

                <ExpenseList
                    expenses={expenses}
                    groupId={id}
                    userId={user._id}
                    onDeleteExpense={handleDeleteExpense}
                />
            </div>
        </div>

        {/* QR Code Modal - for displaying member QR codes */}
        <QRCodeModal
            isOpen={qrModalOpen}
            onClose={() => setQrModalOpen(false)}
            title="Payment QR Code"
            qrCodeUrl={selectedUser?.paymentQRCode || ''}
            userName={selectedUser?.name || ''}
            selectedUser={selectedUser}
        />
    </section>
    );
};

export default GroupDetail;