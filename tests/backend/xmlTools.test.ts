import { readXML } from '../../backend/xmlTools';

test('readXML is defined', () => {
  expect(typeof readXML).toBe('function');
});