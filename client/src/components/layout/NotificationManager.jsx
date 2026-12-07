import { useState, useContext, useCallback } from 'react';
import AuthContext from '../../context/AuthContext';
import useSocketEvents from '../../hooks/useSocketEvents';
import Notification from './Notification';

let nextNotificationId = 1;

const NotificationManager = () => {
    const [notifications, setNotifications] = useState([]);
    const { socket, user } = useContext(AuthContext);

    const push = useCallback((message, type = 'info') => {
        const id = nextNotificationId++;
        setNotifications((prev) => [...prev, { id, message, type }]);
    }, []);

    // Events are sent by the server only to the people they concern.
    // Skip the ones the current user triggered themselves.
    const isMine = (data) => user && data && String(data.actorId) === String(user._id);
    const myId = user ? String(user._id) : null;

    useSocketEvents(user ? socket : null, {
        invitation_received: (data) => {
            push(`${data.inviterName} invited you to join "${data.groupName}". Check your dashboard to respond.`);
        },
        invitation_response: (data) => {
            if (String(data.userId) === myId) return;
            const accepted = data.status === 'accepted';
            push(`${data.userName} ${accepted ? 'joined' : 'declined the invite to'} "${data.groupName}".`, accepted ? 'success' : 'error');
        },
        expense_added: (data) => {
            if (isMine(data)) return;
            const { expense } = data;
            push(`${expense.paidBy.name} added "${expense.description}" (Rs. ${Number(expense.amount).toFixed(2)}) in "${data.groupName}".`);
        },
        expense_deleted: (data) => {
            if (isMine(data)) return;
            push(`"${data.description}" was deleted from one of your groups.`);
        },
        settlement_update: (data) => {
            if (isMine(data)) return;

            // Bulk settlement between two members
            if (data.fromUserId) {
                if (data.action === 'request' && data.toUserId === myId) {
                    push(`${data.fromName} marked their payment to you as sent. Please confirm once you receive it.`);
                } else if (data.action === 'confirm' && data.fromUserId === myId) {
                    push(`${data.toName} confirmed your payment.`, 'success');
                } else if (data.action === 'reject' && data.fromUserId === myId) {
                    push(`${data.toName} hasn't received your payment yet. Please check with them.`, 'error');
                }
                return;
            }

            // Single-expense settlement
            const { expense, action } = data;
            if (!expense) return;
            if (action === 'request' && String(expense.paidBy.user) === myId) {
                push(`A payment was marked as sent for "${expense.description}". Please confirm it.`);
            } else if ((action === 'confirm' || action === 'reject')
                && expense.splitAmong.some((split) => String(split.user) === myId)) {
                push(action === 'confirm'
                    ? `${expense.paidBy.name} confirmed your payment for "${expense.description}".`
                    : `${expense.paidBy.name} hasn't received your payment for "${expense.description}" yet.`,
                action === 'confirm' ? 'success' : 'error');
            }
        },
        member_removed: (data) => {
            if (isMine(data)) return;
            if (String(data.userId) === myId) {
                push(`You were removed from "${data.groupName}".`, 'error');
            }
        },
        group_deleted: (data) => {
            if (isMine(data)) return;
            push(`The group "${data.groupName}" was deleted by its owner.`, 'error');
        }
    });

    const removeNotification = (id) => {
        setNotifications((prev) => prev.filter((notification) => notification.id !== id));
    };

    return (
        <div className="notification-container">
            {notifications.map((notification) => (
                <Notification
                    key={notification.id}
                    message={notification.message}
                    type={notification.type}
                    onClose={() => removeNotification(notification.id)}
                />
            ))}
        </div>
    );
};

export default NotificationManager;
