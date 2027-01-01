import { describe, test, expect } from "@jest/globals";
const _HttpRequest = require('../src/request');
const HttpRequest = _HttpRequest.default || _HttpRequest;
const _HttpResponse = require('../src/response');
const HttpResponse = _HttpResponse.default || _HttpResponse;

function createMockRawReq(overrides = {}) {
    return {
        httpVersionMajor: 1,
        httpVersionMinor: 1,
        httpVersion: '1.1',
        complete: true,
        headers: {},
        trailers: {},
        aborted: false,
        upgrade: false,
        url: '/users/42',
        statusCode: 200,
        statusMessage: 'OK',
        method: 'GET',
        connection: { remoteAddress: '127.0.0.1', encrypted: false },
        ...overrides
    };
}

describe('Request input helper edge cases (#45)', () => {
    test('only() picks keys from mixed query/body/files sources in one call', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = { page: '1', sort: 'name' };
        req.body = { username: 'admin', role: 'root' };
        req.files = { avatar: { name: 'pic.png' } };

        const result = req.only('page', 'username', 'avatar');
        expect(result).toEqual({
            page: '1',
            username: 'admin',
            avatar: { name: 'pic.png' }
        });
        // Keys not requested are absent
        expect(result).not.toHaveProperty('sort');
        expect(result).not.toHaveProperty('role');
    });

    test('only() with duplicate key across sources returns the merged value from all()', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = { id: 'from-query' };
        req.body = { id: 'from-body' };

        // all() merges query then body, so body wins
        expect(req.all().id).toBe('from-body');
        // only() returns the merged value
        expect(req.only('id')).toEqual({ id: 'from-body' });
    });

    test('except() removes a key present in only one source', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = { page: '1', sort: 'name' };
        req.body = { username: 'admin' };
        req.files = { avatar: { name: 'pic.png' } };

        const result = req.except('sort', 'username');
        expect(result).not.toHaveProperty('sort');
        expect(result).not.toHaveProperty('username');
        expect(result).toHaveProperty('page');
        expect(result).toHaveProperty('avatar');
        // Underlying sources are untouched
        expect(req.query).toHaveProperty('sort');
        expect(req.body).toHaveProperty('username');
    });

    test('boolean() handles numeric 0 and boolean false as falsy', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = {
            zero_num: 0,
            bool_false: false,
            one_num: 1,
            bool_true: true,
            str_false: 'false',
            str_zero: '0'
        };

        expect(req.boolean('zero_num')).toBe(false);
        expect(req.boolean('bool_false')).toBe(false);
        expect(req.boolean('one_num')).toBe(true);
        expect(req.boolean('bool_true')).toBe(true);
        expect(req.boolean('str_false')).toBe(false);
        expect(req.boolean('str_zero')).toBe(false);
    });

    test('boolean() with null and undefined values returns false', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = { null_val: null };

        expect(req.boolean('null_val')).toBe(false);
        expect(req.boolean('undefined_val')).toBe(false);
    });

    test('only() and except() with no arguments', () => {
        const req = new HttpRequest(createMockRawReq());
        req.query = { a: '1' };
        req.body = { b: '2' };

        // only() with no keys returns empty object
        expect(req.only()).toEqual({});
        // except() with no keys returns all input unchanged
        expect(req.except()).toEqual(req.all());
    });
});

describe('Response status and header helper edge cases (#45)', () => {
    function createMockRawRes() {
        const { PassThrough } = require('node:stream');
        const stream = new PassThrough();
        const headers = {};
        const rawRes = Object.assign(stream, {
            statusCode: 200,
            headers,
            finished: false,
            getHeader: jest.fn((k) => headers[k.toLowerCase()]),
            setHeader: jest.fn((k, v) => { headers[k.toLowerCase()] = v; }),
            removeHeader: jest.fn((k) => { delete headers[k.toLowerCase()]; }),
            request: { method: 'GET', headers: {}, accepts: jest.fn(() => false), get: jest.fn() },
            connection: { encrypted: false },
            socket: { writable: true, on: jest.fn(), removeListener: jest.fn(), emit: jest.fn() }
        });
        // Stub end() without writing to the underlying stream to avoid "write after end"
        rawRes.end = jest.fn(() => { rawRes.finished = true; return rawRes; });
        return rawRes;
    }

    test('header() and get() handle null and undefined values without throwing', () => {
        const res = new HttpResponse(createMockRawRes());

        // Setting null/undefined should not throw and the value is readable
        res.header('X-Null', null);
        expect(() => res.header('X-Null')).not.toThrow();

        res.header('X-Undefined', undefined);
        expect(() => res.header('X-Undefined')).not.toThrow();
    });

    test('status helper methods return the response for chaining', () => {
        const res = new HttpResponse(createMockRawRes());

        expect(res.ok({ data: 1 })).toBe(res);
        expect(res.created({ data: 1 })).toBe(res);
        expect(res.notFound({ data: 1 })).toBe(res);
        expect(res.internalServerError({ data: 1 })).toBe(res);
    });

    test('type() sets Content-Type from a mime type', () => {
        const res = new HttpResponse(createMockRawRes());
        res.type('application/xml');
        expect(res.header('Content-Type')).toContain('application/xml');

        res.type('json');
        expect(res.header('Content-Type')).toContain('application/json');
    });

    test('get() is an alias for header()', () => {
        const res = new HttpResponse(createMockRawRes());
        res.header('X-Test', 'value');
        expect(res.get('X-Test')).toBe('value');
    });

    test('removeHeader() removes a previously set header', () => {
        const res = new HttpResponse(createMockRawRes());
        res.header('X-Remove', 'val');
        expect(res.header('X-Remove')).toBe('val');

        res.removeHeader('X-Remove');
        expect(res.header('X-Remove')).toBeUndefined();
    });

    test('append() merges string values into an array', () => {
        const res = new HttpResponse(createMockRawRes());
        res.append('X-Multi', 'first');
        res.append('X-Multi', 'second');
        expect(res.header('X-Multi')).toEqual(['first', 'second']);
    });

    test('vary() accepts a string and returns the response', () => {
        const res = new HttpResponse(createMockRawRes());
        const result = res.vary('Accept');
        expect(result).toBe(res);
        expect(res.vary()).toBe(res);
    });
});
