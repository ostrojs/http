import { describe, test, expect, jest } from "@jest/globals";
const _HttpRequest = require('../src/request');
const HttpRequest = _HttpRequest.default || _HttpRequest;
const _HttpResponse = require('../src/response');
const HttpResponse = _HttpResponse.default || _HttpResponse;
const { PassThrough } = require('node:stream');

// Edge cases from issue #45: Request.only()/except()/boolean() and
// Response status/header helpers.
describe('Request input helper edge cases', () => {
    function makeReq() {
        const req = new HttpRequest({
            httpVersion: '1.1', headers: {}, url: '/', method: 'POST',
            connection: { remoteAddress: '127.0.0.1', encrypted: false },
        });
        req.query = { page: '2' };
        req.body = {
            username: 'admin',
            age: 30,
            profile: { city: 'Dhaka', zip: '1205' },
            password: 'secret',
        };
        req.files = {};
        return req;
    }

    test('only() ignores missing keys and keeps nested objects whole', () => {
        const req = makeReq();
        expect(req.only('username', 'missing', 'profile')).toEqual({
            username: 'admin',
            profile: { city: 'Dhaka', zip: '1205' },
        });
        expect(req.only()).toEqual({});
        expect(req.only('missing')).toEqual({});
    });

    test('except() removes listed keys, keeps nested objects, ignores missing', () => {
        const req = makeReq();
        const rest = req.except('password', 'missing');
        expect(rest).not.toHaveProperty('password');
        expect(rest.profile).toEqual({ city: 'Dhaka', zip: '1205' });
        expect(rest.username).toBe('admin');
        // The original input is untouched.
        expect(req.input('password')).toBe('secret');
    });

    test.each([
        ['1', true], [1, true], [true, true], ['true', true],
        ['on', true], ['yes', true],
        ['0', false], [0, false], [false, false], ['false', false],
        ['off', false], ['no', false], ['', false], ['banana', false],
    ])('boolean() parses %p as %p', (value, expected) => {
        const req = makeReq();
        req.body.flag = value;
        expect(req.boolean('flag')).toBe(expected);
    });

    test('boolean() of a missing key is false', () => {
        expect(makeReq().boolean('nope')).toBe(false);
    });
});

describe('Response status/header helper edge cases', () => {
    function makeRes() {
        const stream = new PassThrough();
        const headers = {};
        const req = { method: 'GET', headers: {}, accepts: jest.fn((t) => t[0]), get: jest.fn(() => undefined) };
        const rawRes = Object.assign(stream, {
            statusCode: 200, headers, finished: false,
            getHeader: jest.fn((k) => headers[k.toLowerCase()]),
            setHeader: jest.fn((k, v) => { headers[k.toLowerCase()] = v; }),
            hasHeader: jest.fn((k) => k.toLowerCase() in headers),
            removeHeader: jest.fn((k) => { delete headers[k.toLowerCase()]; }),
            request: req, connection: { encrypted: false },
            socket: { writable: true, on: jest.fn(), removeListener: jest.fn(), emit: jest.fn() },
        });
        const origEnd = stream.end.bind(stream);
        rawRes.end = jest.fn((...args) => { rawRes.finished = true; return origEnd(...args); });
        return { res: new HttpResponse(rawRes), headers };
    }

    test('status() sets the code and chains', () => {
        const { res } = makeRes();
        expect(res.status(201)).toBe(res);
        expect(res.statusCode).toBe(201);
    });

    test('json() sets content type, status and content length', () => {
        const { res, headers } = makeRes();
        res.json({ ok: true }, 202);
        expect(res.statusCode).toBe(202);
        expect(headers['content-type']).toContain('application/json');
        expect(Number(headers['content-length'])).toBe(Buffer.byteLength(JSON.stringify({ ok: true })));
    });

    test('json() keeps a content type the caller already set', () => {
        const { res, headers } = makeRes();
        res.setHeader('Content-Type', 'application/vnd.api+json');
        res.json({ ok: true });
        expect(headers['content-type']).toContain('application/vnd.api+json');
    });

    test('attachment() sets download disposition and type from the name', () => {
        const { res, headers } = makeRes();
        res.attachment('report.pdf');
        expect(headers['content-disposition']).toContain('attachment');
        expect(headers['content-disposition']).toContain('report.pdf');
        expect(headers['content-type']).toContain('application/pdf');
    });

    test('header helpers round-trip and remove', () => {
        const { res } = makeRes();
        res.setHeader('X-Trace', 'abc');
        expect(res.hasHeader('X-Trace')).toBe(true);
        expect(res.getHeader('X-Trace')).toBe('abc');
        res.removeHeader('X-Trace');
        expect(res.hasHeader('X-Trace')).toBe(false);
        expect(res.getHeader('X-Trace')).toBeUndefined();
    });
});
