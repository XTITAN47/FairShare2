import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Subscribe to socket events with named handlers and remove exactly those
 * handlers on cleanup (a bare socket.off('event') would also remove listeners
 * registered by other components, e.g. the notification manager).
 *
 * Handlers always see the latest props/state without re-subscribing.
 */
export default function useSocketEvents(socket, handlers) {
    const handlersRef = useRef(handlers);

    useLayoutEffect(() => {
        handlersRef.current = handlers;
    });

    const eventKey = Object.keys(handlers).sort().join('|');

    useEffect(() => {
        if (!socket || !eventKey) return undefined;

        const bound = eventKey.split('|').map((event) => {
            const listener = (payload) => handlersRef.current[event]?.(payload);
            socket.on(event, listener);
            return [event, listener];
        });

        return () => {
            bound.forEach(([event, listener]) => socket.off(event, listener));
        };
    }, [socket, eventKey]);
}
