import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import jwt
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app.api.routes.auth import router as auth_router
from app.api.routes.documents import router as documents_router
from app.core.settings import Settings
from app.services.auth import JWT_ISSUER, JWT_ALGORITHM, hash_password


class FakeCollection:
    def __init__(self, records=()):
        self.records = list(records)

    async def insert_one(self, record):
        record = record.copy()
        if 'email' in record and any(item.get('email') == record['email'] for item in self.records):
            raise DuplicateKeyError('duplicate email')
        record.setdefault('_id', ObjectId())
        if any(item.get('_id') == record['_id'] for item in self.records):
            raise DuplicateKeyError('duplicate id')
        self.records.append(record)
        return SimpleNamespace(inserted_id=record['_id'])

    async def find_one(self, query, *_args):
        for record in self.records:
            if self.matches(record, query):
                return record.copy()
        return None

    async def update_one(self, query, update, upsert=False):
        record = next((item for item in self.records if self.matches(item, query)), None)
        if record is None and upsert:
            record = {'_id': query.get('_id', ObjectId())}
            if any(item.get('_id') == record['_id'] for item in self.records):
                raise DuplicateKeyError('duplicate id')
            record.update(update.get('$setOnInsert', {}))
            self.records.append(record)
        if record is not None:
            record.update(update.get('$set', {}))
            for key, amount in update.get('$inc', {}).items():
                record[key] = record.get(key, 0) + amount
        return SimpleNamespace(matched_count=int(record is not None and not upsert), modified_count=int(record is not None and not upsert), upserted_id=record['_id'] if record is not None and upsert else None)

    async def update_many(self, query, update):
        changed = 0
        for record in self.records:
            if self.matches(record, query):
                record.update(update.get('$set', {}))
                changed += 1
        return SimpleNamespace(modified_count=changed)

    @staticmethod
    def matches(record, query):
        for key, expected in query.items():
            if key == '$or':
                if not any(FakeCollection.matches(record, part) for part in expected):
                    return False
            elif isinstance(expected, dict) and '$exists' in expected:
                if (key in record) != expected['$exists']:
                    return False
            elif isinstance(expected, dict) and '$in' in expected:
                if record.get(key) not in expected['$in']:
                    return False
            elif record.get(key) != expected:
                return False
        return True


class AuthenticationTests(unittest.TestCase):
    def setUp(self):
        self.settings = Settings(
            jwt_secret_key='test-secret-key-that-is-long-enough-for-hmac-signing',
            legacy_data_claim_token='legacy-claim-token-long-enough-for-tests',
            frontend_origins=['http://localhost:5173'],
        )
        self.app = FastAPI()
        self.app.include_router(auth_router, prefix='/api/v1')
        self.app.include_router(documents_router, prefix='/api/v1')
        self.user_id = ObjectId()
        self.other_user_id = ObjectId()
        self.app.state.users = FakeCollection([
            {'_id': self.user_id, 'name': 'Morgan Lee', 'email': 'morgan@example.com', 'password_hash': hash_password('correct-horse-battery'), 'token_version': 0, 'is_active': True, 'created_at': datetime.now(timezone.utc)},
            {'_id': self.other_user_id, 'name': 'Riley Park', 'email': 'riley@example.com', 'password_hash': hash_password('another-correct-password'), 'token_version': 0, 'is_active': True, 'created_at': datetime.now(timezone.utc)},
        ])
        self.document_id = ObjectId()
        self.other_document_id = ObjectId()
        self.app.state.documents = FakeCollection([
            {'_id': self.document_id, 'owner_id': str(self.user_id), 'original_filename': 'mine.pdf', 'file_size_bytes': 100, 'page_count': 1, 'sha256': 'mine', 'status': 'ready', 'created_at': datetime.now(timezone.utc)},
            {'_id': self.other_document_id, 'owner_id': str(self.other_user_id), 'original_filename': 'theirs.pdf', 'file_size_bytes': 100, 'page_count': 1, 'sha256': 'theirs', 'status': 'ready', 'created_at': datetime.now(timezone.utc)},
        ])
        self.app.state.jobs = FakeCollection()
        self.app.state.pages = FakeCollection()
        self.app.state.document_chunks = FakeCollection()
        foreign_artifact_id = ObjectId()
        foreign_conversation_id = ObjectId()
        self.app.state.generated_artifacts = FakeCollection([{
            '_id': foreign_artifact_id, 'document_id': self.document_id, 'owner_id': str(self.other_user_id),
            'document_sha256': 'mine', 'type': 'summary', 'config': {}, 'result': {}, 'created_at': datetime.now(timezone.utc),
        }])
        self.app.state.conversations = FakeCollection([{
            '_id': foreign_conversation_id, 'document_id': self.document_id, 'owner_id': str(self.other_user_id),
            'title': 'Private chat', 'messages': [], 'created_at': datetime.now(timezone.utc), 'updated_at': datetime.now(timezone.utc),
        }])
        self.foreign_artifact_id = foreign_artifact_id
        self.foreign_conversation_id = foreign_conversation_id
        self.app.state.auth_migrations = FakeCollection()
        self.patches = [
            patch('app.api.routes.auth.get_settings', return_value=self.settings),
            patch('app.api.dependencies.get_settings', return_value=self.settings),
            patch('app.api.routes.documents.get_settings', return_value=self.settings),
        ]
        for item in self.patches:
            item.start()
        self.addCleanup(lambda: [item.stop() for item in self.patches])
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_registration_login_rejection_and_logout(self):
        response = self.client.post('/api/v1/auth/register', json={
            'name': 'Taylor Reed', 'email': 'Taylor@Example.com', 'password': 'safe-password-123',
        })
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['email'], 'taylor@example.com')
        cookie = response.headers['set-cookie'].lower()
        self.assertIn('httponly', cookie)
        self.assertIn('samesite=lax', cookie)
        self.assertNotIn('password', response.json())
        self.assertEqual(self.client.get('/api/v1/auth/me').status_code, 200)
        duplicate = self.client.post('/api/v1/auth/register', json={
            'name': 'Another', 'email': 'taylor@example.com', 'password': 'safe-password-123',
        })
        self.assertEqual(duplicate.status_code, 409)
        self.client.post('/api/v1/auth/logout')
        self.assertEqual(self.client.get('/api/v1/auth/me').status_code, 401)

        rejected = self.client.post('/api/v1/auth/login', json={
            'email': 'morgan@example.com', 'password': 'incorrect-password',
        })
        self.assertEqual(rejected.status_code, 401)
        accepted = self.client.post('/api/v1/auth/login', json={
            'email': 'MORGAN@example.com', 'password': 'correct-horse-battery',
        })
        self.assertEqual(accepted.status_code, 200)
        profile = self.client.patch('/api/v1/auth/me', json={'name': 'Morgan Updated', 'email': 'updated@example.com'})
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(self.client.get('/api/v1/auth/me').json()['email'], 'updated@example.com')

    def test_missing_and_expired_sessions_cannot_read_private_routes(self):
        self.assertEqual(self.client.get('/api/v1/documents').status_code, 401)
        expired = jwt.encode({
            'sub': str(self.user_id), 'ver': 0, 'iat': datetime.now(timezone.utc) - timedelta(hours=2),
            'exp': datetime.now(timezone.utc) - timedelta(hours=1), 'iss': JWT_ISSUER,
        }, self.settings.jwt_secret_key.get_secret_value(), algorithm=JWT_ALGORITHM)
        self.client.cookies.set('pagewise_session', expired, path='/api/v1')
        self.assertEqual(self.client.get('/api/v1/documents').status_code, 401)

    def test_user_cannot_read_another_users_document_or_pdf_routes(self):
        token = jwt.encode({
            'sub': str(self.user_id), 'ver': 0, 'iat': datetime.now(timezone.utc),
            'exp': datetime.now(timezone.utc) + timedelta(minutes=5), 'iss': JWT_ISSUER,
        }, self.settings.jwt_secret_key.get_secret_value(), algorithm=JWT_ALGORITHM)
        self.client.cookies.set('pagewise_session', token, path='/api/v1')
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.document_id}').status_code, 200)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.other_document_id}').status_code, 404)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.other_document_id}/file').status_code, 404)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.other_document_id}/conversations').status_code, 404)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.other_document_id}/artifacts').status_code, 404)
        self.assertEqual(self.client.post(f'/api/v1/documents/{self.other_document_id}/chat', json={'question': 'What does this say?'}).status_code, 404)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.document_id}/artifacts/{self.foreign_artifact_id}').status_code, 404)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.document_id}/conversations/{self.foreign_conversation_id}').status_code, 404)

    def test_legacy_claim_preserves_records_and_is_one_time(self):
        legacy_document_id = ObjectId()
        self.app.state.documents.records.append({
            '_id': legacy_document_id, 'owner_id': 'local-user', 'original_filename': 'legacy.pdf',
            'file_size_bytes': 100, 'page_count': 1, 'sha256': 'legacy', 'status': 'ready', 'created_at': datetime.now(timezone.utc),
        })
        related = [self.app.state.pages, self.app.state.document_chunks, self.app.state.generated_artifacts, self.app.state.conversations]
        for collection in related:
            collection.records.append({'_id': ObjectId(), 'owner_id': 'local-user', 'document_id': legacy_document_id})
        logged_in = self.client.post('/api/v1/auth/login', json={'email': 'morgan@example.com', 'password': 'correct-horse-battery'})
        self.assertEqual(logged_in.status_code, 200)
        response = self.client.post('/api/v1/auth/claim-legacy-data', json={'token': self.settings.legacy_data_claim_token.get_secret_value()})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['documents_migrated'], 1)
        self.assertEqual(response.json()['related_records_migrated'], 4)
        migrated = next(record for record in self.app.state.documents.records if record['_id'] == legacy_document_id)
        self.assertEqual(migrated['owner_id'], logged_in.json()['id'])
        second = self.client.post('/api/v1/auth/claim-legacy-data', json={'token': self.settings.legacy_data_claim_token.get_secret_value()})
        self.assertEqual(second.status_code, 409)
        self.assertTrue(any(record['_id'] == legacy_document_id for record in self.app.state.documents.records))

    def test_legacy_claim_waits_for_active_document_processing(self):
        legacy_document_id = ObjectId()
        self.app.state.documents.records.append({
            '_id': legacy_document_id, 'owner_id': 'local-user', 'original_filename': 'processing.pdf',
            'file_size_bytes': 100, 'page_count': 1, 'sha256': 'processing', 'status': 'processing', 'created_at': datetime.now(timezone.utc),
        })
        self.app.state.jobs.records.append({'_id': ObjectId(), 'document_id': legacy_document_id, 'status': 'running'})
        self.client.post('/api/v1/auth/login', json={'email': 'morgan@example.com', 'password': 'correct-horse-battery'})
        response = self.client.post('/api/v1/auth/claim-legacy-data', json={'token': self.settings.legacy_data_claim_token.get_secret_value()})
        self.assertEqual(response.status_code, 409)
        document = next(record for record in self.app.state.documents.records if record['_id'] == legacy_document_id)
        self.assertEqual(document['owner_id'], 'local-user')
        self.assertEqual(self.app.state.auth_migrations.records[0]['status'], 'failed')


if __name__ == '__main__':
    unittest.main()
