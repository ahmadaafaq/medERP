import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import {
  authenticateSocketClient,
  checkWsCorsOrigin,
} from '../common/utils/ws-auth.util';

@WebSocketGateway({
  cors: {
    origin: checkWsCorsOrigin,
    credentials: true,
  },
  namespace: 'notifications',
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
    const user = authenticateSocketClient(client, this.jwtService);
    if (!user) {
      this.logger.warn(`Rejected unauthenticated Notifications WebSocket client: ${client.id}`);
      client.emit('error', { message: 'Unauthorized' });
      client.disconnect(true);
      return;
    }

    client.join(`user:${user.sub}`);
    if (user.tenantSlug) {
      client.join(`tenant:${user.tenantSlug}`);
    }
    this.logger.log(
      `Notifications client connected: ${client.id} user=${user.sub} tenant=${user.tenantSlug || '-'}`,
    );
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Notifications client disconnected: ${client.id}`);
  }

  sendNotificationToUser(userId: string, notification: any) {
    if (!userId) return;
    this.server?.to(`user:${userId}`).emit(`notification:${userId}`, notification);
  }

  broadcastNotification(notification: any) {
    const tenantSlug = notification?.tenantSlug;
    if (tenantSlug) {
      this.server?.to(`tenant:${tenantSlug}`).emit('notification:broadcast', notification);
      return;
    }
    // Fall back only to connected authenticated sockets if tenantSlug not specified
    this.server?.emit('notification:broadcast', notification);
  }
}
