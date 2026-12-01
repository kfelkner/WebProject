import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TracksPageComponent } from './tracks-page';
import { TrackService } from '../../shared/services/track.service';
import { Track } from '../../shared/models/track.model';

const track: Track = {
  id: 'track-1',
  title: 'Demo',
  originalName: 'demo.mp3',
  mimeType: 'audio/mpeg',
  size: 1024,
  createdAt: '2026-10-05T10:00:00.000Z',
  hasCover: false,
};

describe('TracksPageComponent', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let component: TracksPageComponent;
  let service: {
    list: ReturnType<typeof vi.fn>;
    upload: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    audio: ReturnType<typeof vi.fn>;
    cover: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      list: vi.fn(() =>
        of({ items: [track], page: 1, limit: 5, total: 1, pages: 1 }),
      ),
      upload: vi.fn(),
      delete: vi.fn(),
      audio: vi.fn(),
      cover: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [{ provide: TrackService, useValue: service }],
    }).compileComponents();

    fixture = TestBed.createComponent(TracksPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('updates upload progress and refreshes after the final response', () => {
    const events = new Subject<HttpEvent<Track>>();
    service.upload.mockReturnValue(events.asObservable());
    component.file = new File(['audio'], 'demo.mp3', { type: 'audio/mpeg' });

    component.upload();
    expect(component.uploading()).toBe(true);

    events.next({
      type: HttpEventType.UploadProgress,
      loaded: 50,
      total: 100,
    });
    expect(component.uploadProgress()).toBe(50);

    events.next(
      new HttpResponse({
        body: track,
        status: 201,
        url: '/api/tracks',
      }),
    );

    expect(component.uploading()).toBe(false);
    expect(component.uploadProgress()).toBe(100);
    expect(component.uploadSuccess()).toContain('successfully');
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it('locks deletion, reports success, and reloads the list', () => {
    const deletion = new Subject<void>();
    service.delete.mockReturnValue(deletion.asObservable());
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    component.deleteTrack(track);
    expect(component.deletingTrackId()).toBe(track.id);
    expect(service.delete).toHaveBeenCalledWith(track.id);

    deletion.next();
    deletion.complete();

    expect(component.deletingTrackId()).toBeNull();
    expect(component.deleteSuccess()).toContain('successfully');
    expect(service.list).toHaveBeenCalledTimes(2);
  });
});
