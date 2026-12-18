
import { io } from 'socket.io-client';
import { API_CONFIG } from '../constants/config';

let barberSocket = null;
// Read on every (re)connection, so a refreshed token is used.
let socketToken = null;

export const connectBarberSocket = (token) => {
  if (!token) {
    console.log('Socket connection skipped: Token missing');
    return null;
  }

  socketToken = token;

  // Reuse the socket, so screens keep their listeners. Logout removes it.
  if (barberSocket) {
    if (!barberSocket.connected) barberSocket.connect();
    return barberSocket;
  }

  barberSocket = io(API_CONFIG.BASE_URL, {
    autoConnect: false,
    auth: (send) => send({ token: socketToken }),
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelayMax: 30000,
    reconnectionDelay: 2000,
  });

  barberSocket.on('connect', () => {
    console.log('Barber Socket Connected:', barberSocket.id);
  });

  barberSocket.on('connect_error', (error) => {
    console.log('Barber Socket Error:', error.message);
  });

  barberSocket.on('disconnect', (reason) => {
    console.log('Barber Socket Disconnected:', reason);
  });

  barberSocket.connect();

  return barberSocket;
};

export const disconnectBarberSocket = () => {
  socketToken = null;
  if (barberSocket) {
    barberSocket.disconnect();
    barberSocket = null;
    console.log('Barber Socket Disconnected Successfully');
  }
};

export const getBarberSocket = () => barberSocket;
