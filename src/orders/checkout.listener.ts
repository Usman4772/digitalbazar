import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { CHECKOUT_PLACED, type CheckoutPlacedEvent } from './checkout.events.js';

/**
 * Side jobs after a checkout commits (notifications, emails, WhatsApp, etc.).
 * For now it only logs. Runs async so it can never fail the checkout.
 */
@Injectable()
export class CheckoutListener {
  private readonly logger = new Logger('CheckoutEvents');

  @OnEvent(CHECKOUT_PLACED, { async: true })
  handlePlaced(event: CheckoutPlacedEvent) {
    this.logger.log(
      `Checkout ${event.checkoutId} placed: PKR ${event.total} across ${event.businessOrders.length} business order(s) ` +
        event.businessOrders
          .map((o) => `[order ${o.id} → business ${o.businessId}, PKR ${o.total}]`)
          .join(' '),
    );
  }
}
