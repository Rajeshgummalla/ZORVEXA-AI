import { io } from 'socket.io-client';

let socketInstance = null;

/**
 * Authenticated Socket.IO client factory for live review progress.
 */
export function getSocketClient(accessToken) {
  const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;

  if (!socketInstance) {
    socketInstance = io(socketUrl, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      auth: { token: accessToken || '' },
    });
  } else if (accessToken) {
    socketInstance.auth = { token: accessToken };
  }

  return socketInstance;
}
