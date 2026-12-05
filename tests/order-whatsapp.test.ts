import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVideoServerGroups, fetchVideoServerGroups } from '../lib/video-delivery';
import { orderWhatsAppMessage } from '../lib/order-message';
import type { OrderDTO } from '../types/order';

test('group parser excludes individual chats, deduplicates valid groups and accepts subject names', () => {
  assert.deepEqual(parseVideoServerGroups([{id: '123@g.us', name: 'Office'}, {id: '123@g.us', subject: 'Office'}, {id: '966501234567@c.us', name: 'Private'}, {id: 'https://example.com', name: 'Invalid'}]), [{id: '123@g.us', name: 'Office'}]);
  assert.deepEqual(parseVideoServerGroups({groups: [{id: '120363123456789012-1234567890@g.us', subject: 'Dashed group'}, {id: '123@g.us'}]}), [{id: '123@g.us', name: '123@g.us'}, {id: '120363123456789012-1234567890@g.us', name: 'Dashed group'}]);
  assert.throws(() => parseVideoServerGroups(false));
  assert.throws(() => parseVideoServerGroups({groups: 'nope'}));
});
test('order messages include full request and use selected language', () => {
  const order: OrderDTO = {_id: 'test', customerName: 'Ali', customerPhone: '+966501234567', requestedCategory: 'land', requestedListingType: 'sale', notes: '600 m² in Riyadh', status: 'pending', createdAt: '', updatedAt: ''};
  const en = orderWhatsAppMessage(order, 'en'), ar = orderWhatsAppMessage(order, 'ar');
  assert.match(en, /Property request/); assert.match(ar, /طلب عقار/);
  for (const message of [en, ar]) { assert.match(message, /Ali/); assert.match(message, /600 m² in Riyadh/); assert.doesNotMatch(message, /localhost|undefined/); }
});

test('group loader uses the video server endpoint and returns only groups', async () => {
  const groups = await fetchVideoServerGroups({url: 'https://video.example', key: 'test'}, async (url, options) => {
    assert.equal(url, 'https://video.example/whatsapp/groups');
    assert.equal(options?.cache, 'no-store');
    assert.equal(new Headers(options?.headers).get('X-API-Key'), 'test');
    return Response.json({groups: [{id: '123@g.us', name: 'Office'}, {id: '966500000000@c.us', name: 'Private customer'}]});
  });
  assert.deepEqual(groups, [{id: '123@g.us', name: 'Office'}]);
  const bare = await fetchVideoServerGroups({url: 'https://video.example', key: 'test'}, async () => Response.json([{id: '120363111-222@g.us', subject: 'Dashed'}, {id: 'bad', name: 'Skip me'}]));
  assert.deepEqual(bare, [{id: '120363111-222@g.us', name: 'Dashed'}]);
  await assert.rejects(fetchVideoServerGroups({url: 'https://video.example', key: 'test'}, async () => new Response(null, {status: 503})), /Could not load groups/);
  await assert.rejects(fetchVideoServerGroups({url: 'https://video.example', key: 'test'}, async () => { throw new Error('down'); }), /down/);
});
